import type { Db } from "../db/open.ts";

/**
 * What each searchable table contributes to the `search_fts` index: one row per
 * source row, rowid = id * ROWID_STRIDE + slot, a `name` column (ranked first)
 * and a `content` column. Migration 0062 holds the same expressions as triggers
 * and as the backfill (0041 introduced the index at stride 8); a test compares
 * both so they cannot drift. See adr/ADR-l61fnd1-FND-1-fts5-search-index.md
 */
export const ROWID_STRIDE = 16;

export type FtsDoc = {
  table: string;
  slot: number;
  name: (r: string) => string;
  content: (r: string) => string;
  /**
   * Child table whose rows feed `content` through a subquery (quote lines,
   * sequence steps). The parent row is written before its children exist, so
   * triggers on the child refresh the parent's index row on every child write.
   */
  child?: { table: string; fk: string };
};

/** json_each over a column, tolerating malformed JSON (a rebuild or backfill must never abort). */
const each = (column: string): string =>
  `json_each(case when json_valid(${column}) then ${column} else '[]' end)`;

const attachmentTitles = (column: string): string =>
  `(select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from ${each(column)} a)`;

export const FTS_DOCS: readonly FtsDoc[] = [
  {
    table: "companies",
    slot: 0,
    name: (r) => `${r}.name`,
    content: (r) =>
      `concat_ws(' ', ${["sector", "description", "website", "phone_number", "zipcode", "city", "state_abbr"].map((c) => `${r}.${c}`).join(", ")})`,
  },
  {
    table: "contact_refs",
    slot: 1,
    name: (r) => `concat_ws(' ', ${r}.first_name, ${r}.last_name)`,
    content: (r) =>
      `concat_ws(' ', ${r}.title, ${r}.background,
      (select group_concat(case when e.type = 'object' then json_extract(e.value, '$.email') end, ' ') from ${each(`${r}.email_jsonb`)} e),
      (select group_concat(case when p.type = 'object' then json_extract(p.value, '$.number') end, ' ') from ${each(`${r}.phone_jsonb`)} p))`,
  },
  {
    table: "deals",
    slot: 2,
    name: (r) => `${r}.name`,
    content: (r) =>
      `concat_ws(' ', ${r}.description, (select group_concat(k.value, ' ') from ${each(`${r}.categories`)} k))`,
  },
  {
    table: "tasks",
    slot: 3,
    name: () => `''`,
    content: (r) => `concat_ws(' ', ${r}.text, ${r}.type)`,
  },
  {
    table: "contact_notes",
    slot: 4,
    name: () => `''`,
    content: (r) =>
      `concat_ws(' ', ${r}.text, ${attachmentTitles(`${r}.attachments`)})`,
  },
  {
    table: "deal_notes",
    slot: 5,
    name: () => `''`,
    content: (r) =>
      `concat_ws(' ', ${r}.text, ${attachmentTitles(`${r}.attachments`)})`,
  },
  {
    table: "custom_records",
    slot: 6,
    name: (r) => `${r}.title`,
    content: (r) =>
      `(select group_concat(v.value, ' ') from ${each(`${r}.data`).replace("'[]'", "'{}'")} v where v.type in ('text', 'integer', 'real'))`,
  },
  {
    table: "quotes",
    slot: 7,
    name: (r) => `coalesce(${r}.number, '')`,
    content: (r) =>
      `concat_ws(' ', ${r}.status, ${r}.notes, (select group_concat(l.label, ' ') from quote_lines l where l.quote_id = ${r}.id))`,
    child: { table: "quote_lines", fk: "quote_id" },
  },
  {
    table: "sequences",
    slot: 8,
    name: (r) => `${r}.name`,
    content: (r) =>
      `coalesce((select group_concat(st.text, ' ') from sequence_steps st where st.sequence_id = ${r}.id), '')`,
    child: { table: "sequence_steps", fk: "sequence_id" },
  },
  {
    table: "tags",
    slot: 9,
    name: (r) => `${r}.name`,
    content: (r) => `${r}.color`,
  },
];

const insertSelect = (d: FtsDoc): string =>
  `insert into search_fts (rowid, name, content)
select r.id * ${ROWID_STRIDE} + ${d.slot}, ${d.name("r")}, ${d.content("r")} from ${d.table} r`;

/** Empty the index and repopulate it from the tables. Safe to run at any time. */
export function rebuildSearchIndex(db: Db): void {
  db.transaction(() => {
    db.exec("delete from search_fts");
    for (const d of FTS_DOCS) db.exec(insertSelect(d));
  })();
}

/** Names of the three sync triggers of a table (a parent or a child). */
const triggerNames = (table: string): string[] =>
  ["ai", "au", "ad"].map((kind) => `${table}_fts_${kind}`);

/**
 * SQL that (re)installs the search_fts triggers and refills the index from
 * FTS_DOCS: drop every old trigger, empty the index, recreate the triggers and
 * backfill. Migration 0062 holds exactly this SQL below its header comment (a
 * test compares both, so the file and FTS_DOCS cannot drift).
 */
export function ftsMigrationSql(): string {
  const parts: string[] = [];
  for (const d of FTS_DOCS) {
    const rowid = (o: string) => `${o}.id * ${ROWID_STRIDE} + ${d.slot}`;
    const doc = `insert into search_fts (rowid, name, content)
    values (${rowid("new")}, ${d.name("new")}, ${d.content("new")});`;
    const del = (o: string) =>
      `delete from search_fts where rowid = ${rowid(o)};`;
    parts.push(
      `create trigger ${d.table}_fts_ai after insert on ${d.table} begin
    ${doc}
end;
create trigger ${d.table}_fts_au after update on ${d.table} begin
    ${del("old")}
    ${doc}
end;
create trigger ${d.table}_fts_ad after delete on ${d.table} begin
    ${del("old")}
end;`,
    );
    if (d.child) {
      const { table, fk } = d.child;
      const childRowid = (o: string) =>
        `${o}.${fk} * ${ROWID_STRIDE} + ${d.slot}`;
      // Delete then re-insert, guarded by the parent still existing: on a
      // cascading parent delete the re-insert finds no parent and adds nothing.
      const refresh = (o: string) => `delete from search_fts where rowid = ${childRowid(o)};
    insert into search_fts (rowid, name, content)
    select ${childRowid(o)}, ${d.name("par")}, ${d.content("par")} from ${d.table} par where par.id = ${o}.${fk};`;
      parts.push(
        `create trigger ${table}_fts_ai after insert on ${table} begin
    ${refresh("new")}
end;
create trigger ${table}_fts_au after update on ${table} begin
    ${refresh("old")}
    ${refresh("new")}
end;
create trigger ${table}_fts_ad after delete on ${table} begin
    ${refresh("old")}
end;`,
      );
    }
  }
  const drops = FTS_DOCS.flatMap((d) => [
    ...triggerNames(d.table),
    ...(d.child ? triggerNames(d.child.table) : []),
  ])
    .map((name) => `drop trigger if exists ${name};`)
    .join("\n");
  return [
    drops,
    "delete from search_fts;",
    ...parts,
    ...FTS_DOCS.map(insertSelect).map((s) => s + ";"),
  ].join("\n\n");
}
