import type { Db } from "../db/open.ts";
import { ROWID_STRIDE } from "../search/ftsDocs.ts";
import type { SqlValue } from "./query.ts";

/**
 * Global search across the record tables.
 * Backed by the SQLite FTS5 table `search_fts` (migrations 0041 and 0062):
 * accents are folded and each word matches as a prefix of a token, not
 * anywhere in it. Kept from upstream: every word must match, each resource
 * returns at most `maxResults` rows (cap 200, per resource and not overall),
 * companies, contacts, deals and quotes rank a name match first, ties and the
 * rest go newest first. Sequences are own data: without a viewer they match
 * nothing, and a non-admin viewer only matches their own rows.
 */
export const SEARCH_RESOURCES = [
  "companies",
  "contacts",
  "deals",
  "tasks",
  "contact_notes",
  "deal_notes",
  "custom_records",
  "quotes",
  "sequences",
  "tags",
] as const;
export type SearchResource = (typeof SEARCH_RESOURCES)[number];

export const DEFAULT_MAX_RESULTS = 50;
export const MAX_RESULTS_CAP = 200;
const MAX_WORDS = 8;

export type SearchResult = {
  resource: SearchResource;
  record_id: number;
  title: string | null;
  subtitle: string | null;
  contact_id: number | null;
  deal_id: number | null;
  date: string | null;
  content: string;
  /** Key of the custom object, for a custom record. */
  object_key: string | null;
};

type Spec = {
  from: string;
  where?: string;
  /** Expression of the name field, weighted first; absent for tasks and notes. */
  name?: string;
  /** Other searched fields, in their original form. */
  content: string;
  title: string;
  subtitle: string;
  contactId: string;
  dealId: string;
  date: string;
  objectKey?: string;
  /**
   * Owner column of an own-data resource (sequences): rows are limited to the
   * viewer's own, the super-admin sees all, and no viewer matches nothing.
   */
  owner?: string;
};

const NULL = "null";
const attachmentTitles = (column: string): string =>
  `(select group_concat(case when a.type = 'object' then json_extract(a.value, '$.title') end, ' ') from json_each(${column}) a)`;
const fullName = (alias: string): string =>
  `concat_ws(' ', ${alias}.first_name, ${alias}.last_name)`;
const contactName = (alias: string): string =>
  `(select ${fullName("x")} from contact_refs x where x.id = ${alias}.contact_id)`;

const SPECS: Record<SearchResource, Spec> = {
  companies: {
    from: "companies c",
    name: "c.name",
    content:
      "concat_ws(' · ', c.sector, c.description, c.website, c.phone_number, c.zipcode, c.city, c.state_abbr)",
    title: "c.name",
    subtitle: "c.sector",
    contactId: NULL,
    dealId: NULL,
    date: "c.created_at",
  },
  contacts: {
    from: "contact_refs co",
    name: fullName("co"),
    content: `concat_ws(' · ', co.title, co.background,
      (select group_concat(case when e.type = 'object' then json_extract(e.value, '$.email') end, ' ') from json_each(co.email_jsonb) e),
      (select group_concat(case when p.type = 'object' then json_extract(p.value, '$.number') end, ' ') from json_each(co.phone_jsonb) p))`,
    title: fullName("co"),
    subtitle: "(select cc.name from companies cc where cc.id = co.company_id)",
    contactId: "co.id",
    dealId: NULL,
    date: "co.first_seen",
  },
  deals: {
    from: "deals d",
    where: "d.archived_at is null",
    name: "d.name",
    content: `concat_ws(' · ', d.description,
      (select group_concat(k.value, ' · ') from json_each(d.categories) k))`,
    title: "d.name",
    subtitle: "(select dc.name from companies dc where dc.id = d.company_id)",
    contactId: NULL,
    dealId: "d.id",
    date: "d.created_at",
  },
  tasks: {
    from: "tasks t",
    where: "t.done_date is null",
    content: "concat_ws(' · ', t.text, t.type)",
    title: "substr(t.text, 1, 200)",
    subtitle: contactName("t"),
    contactId: "t.contact_id",
    dealId: NULL,
    date: "t.created_at",
  },
  contact_notes: {
    from: "contact_notes cn",
    content: `concat_ws(' · ', cn.text, ${attachmentTitles("cn.attachments")})`,
    title: "substr(cn.text, 1, 200)",
    subtitle: contactName("cn"),
    contactId: "cn.contact_id",
    dealId: NULL,
    date: "cn.date",
  },
  deal_notes: {
    from: "deal_notes dn join deals nd on nd.id = dn.deal_id",
    where: "nd.archived_at is null",
    content: `concat_ws(' · ', dn.text, ${attachmentTitles("dn.attachments")})`,
    title: "substr(dn.text, 1, 200)",
    subtitle: "nd.name",
    contactId: NULL,
    dealId: "dn.deal_id",
    date: "dn.date",
  },
  custom_records: {
    from: "custom_records cr join custom_objects co2 on co2.id = cr.object_id",
    name: "cr.title",
    content: `(select group_concat(v.value, ' · ') from json_each(cr.data) v where v.type in ('text', 'integer', 'real'))`,
    title: "cr.title",
    subtitle: "co2.label",
    contactId: NULL,
    dealId: NULL,
    date: "cr.created_at",
    objectKey: "co2.key",
  },
  quotes: {
    from: "quotes q join deals qd on qd.id = q.deal_id",
    name: "q.number",
    content: "concat_ws(' · ', q.status, q.notes)",
    title: "q.number",
    subtitle: "qd.name",
    contactId: NULL,
    dealId: "q.deal_id",
    date: "strftime('%Y-%m-%dT%H:%M:%fZ', q.created_at / 1000, 'unixepoch')",
  },
  sequences: {
    from: "sequences s",
    name: "s.name",
    content: "''",
    title: "s.name",
    subtitle: "null",
    contactId: NULL,
    dealId: NULL,
    date: "strftime('%Y-%m-%dT%H:%M:%fZ', s.created_at / 1000, 'unixepoch')",
    owner: "s.owner_id",
  },
  tags: {
    from: "tags tg",
    name: "tg.name",
    content: "tg.color",
    title: "tg.name",
    subtitle: "tg.color",
    contactId: NULL,
    dealId: NULL,
    date: "null",
  },
};

const RECORD_ID: Record<SearchResource, string> = {
  companies: "c.id",
  contacts: "co.id",
  deals: "d.id",
  tasks: "t.id",
  contact_notes: "cn.id",
  deal_notes: "dn.id",
  custom_records: "cr.id",
  quotes: "q.id",
  sequences: "s.id",
  tags: "tg.id",
};

/** Lowercased words of the query. Letters and digits only, so no LIKE wildcard can get through. At most MAX_WORDS. */
export function searchWords(query: string): string[] {
  return (query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(
    0,
    MAX_WORDS,
  );
}

const SLOT: Record<SearchResource, number> = {
  companies: 0,
  contacts: 1,
  deals: 2,
  tasks: 3,
  contact_notes: 4,
  deal_notes: 5,
  custom_records: 6,
  quotes: 7,
  sequences: 8,
  tags: 9,
};

/** Who searches: owner-scoped resources (sequences) are limited to their rows. */
export type SearchViewer = { userId: number; superAdmin: boolean };

/** FTS5 query: every word is a prefix term, implicitly ANDed. Words hold letters and digits only, so quoting is enough. */
const ftsTerms = (words: string[]): string =>
  words.map((w) => `"${w}"*`).join(" ");

function branch(
  resource: SearchResource,
  words: string[],
  limit: number,
  viewer?: SearchViewer,
): { sql: string; params: SqlValue[] } {
  const spec = SPECS[resource];
  const docId = `${RECORD_ID[resource]} * ${ROWID_STRIDE} + ${SLOT[resource]}`;
  const hit = `${docId} in (select rowid from search_fts where search_fts match ?)`;
  const rank = spec.name ? `case when ${hit} then 1 else 0 end` : "0";
  const terms = ftsTerms(words);
  const conditions: string[] = [];
  if (spec.where) conditions.push(spec.where);
  conditions.push(hit);
  // Placeholder order in the SQL text: the rank match, the where match, the
  // owner, then the limit.
  const params: SqlValue[] = [
    ...(spec.name ? [`name : (${terms})`] : []),
    terms,
  ];
  if (spec.owner) {
    if (!viewer) conditions.push("0");
    else if (!viewer.superAdmin) {
      conditions.push(`${spec.owner} = ?`);
      params.push(viewer.userId);
    }
  }
  const where = conditions.join(" and ");
  const sql = `select * from (select '${resource}' as resource, ${RECORD_ID[resource]} as record_id,
      ${spec.title} as title, ${spec.subtitle} as subtitle, ${spec.contactId} as contact_id,
      ${spec.dealId} as deal_id, ${spec.date} as date, ${spec.content} as content, ${spec.objectKey ?? NULL} as object_key, ${rank} as rank
    from ${spec.from} where ${where}
    order by rank desc, date desc, record_id desc limit ?)`;
  params.push(limit);
  return { sql, params };
}

export function globalSearch(
  db: Db,
  query: string,
  resources: readonly SearchResource[] = SEARCH_RESOURCES,
  maxResults: number = DEFAULT_MAX_RESULTS,
  viewer?: SearchViewer,
): SearchResult[] {
  const words = searchWords(query);
  const limit = Math.min(maxResults, MAX_RESULTS_CAP);
  if (words.length === 0 || limit < 1) return [];
  const wanted = SEARCH_RESOURCES.filter((r) => resources.includes(r));
  if (wanted.length === 0) return [];
  const parts = wanted.map((r) => branch(r, words, limit, viewer));
  const sql = `select resource, record_id, title, subtitle, contact_id, deal_id, date, content, object_key
    from (${parts.map((p) => p.sql).join(" union all ")})
    order by rank desc, date desc`;
  return db
    .prepare(sql)
    .all(...parts.flatMap((p) => p.params)) as SearchResult[];
}
