import type { Db } from "../db/open.ts";
import type { SqlValue } from "./query.ts";

/**
 * Global search, ported from supabase/schemas/08_search.sql (global_search).
 * Differences from upstream: LIKE instead of full-text search (FTS5 is
 * deferred), so a word matches anywhere in a field, and accents are not folded.
 * Kept from upstream: every word must match, each resource returns at most
 * `maxResults` rows (cap 200, per resource and not overall), companies,
 * contacts and deals rank a name match first, ties and the rest go newest first.
 */
export const SEARCH_RESOURCES = [
  "companies",
  "contacts",
  "deals",
  "tasks",
  "contact_notes",
  "deal_notes",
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
};

const NULL = "null";
const attachmentTitles = (column: string): string =>
  `(select group_concat(json_extract(a.value, '$.title'), ' ') from json_each(${column}) a)`;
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
      (select group_concat(json_extract(e.value, '$.email'), ' ') from json_each(co.email_jsonb) e),
      (select group_concat(json_extract(p.value, '$.number'), ' ') from json_each(co.phone_jsonb) p))`,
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
};

const RECORD_ID: Record<SearchResource, string> = {
  companies: "c.id",
  contacts: "co.id",
  deals: "d.id",
  tasks: "t.id",
  contact_notes: "cn.id",
  deal_notes: "dn.id",
};

/** Lowercased words of the query. Letters and digits only, so no LIKE wildcard can get through. At most MAX_WORDS. */
export function searchWords(query: string): string[] {
  return (query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(
    0,
    MAX_WORDS,
  );
}

const like = (word: string): string => `%${word}%`;

function branch(
  resource: SearchResource,
  words: string[],
  limit: number,
): { sql: string; params: SqlValue[] } {
  const spec = SPECS[resource];
  const haystack = `lower(concat_ws(' ', ${spec.name ?? NULL}, ${spec.content}))`;
  const nameHay = spec.name ? `lower(${spec.name})` : null;
  const matchAll = words.map(() => `${haystack} like ?`).join(" and ");
  const rank = nameHay
    ? `case when ${words.map(() => `${nameHay} like ?`).join(" and ")} then 1 else 0 end`
    : "0";
  const where = [spec.where, matchAll].filter(Boolean).join(" and ");
  const sql = `select * from (select '${resource}' as resource, ${RECORD_ID[resource]} as record_id,
      ${spec.title} as title, ${spec.subtitle} as subtitle, ${spec.contactId} as contact_id,
      ${spec.dealId} as deal_id, ${spec.date} as date, ${spec.content} as content, ${rank} as rank
    from ${spec.from} where ${where}
    order by rank desc, date desc, record_id desc limit ?)`;
  const wordParams = words.map(like);
  return {
    sql,
    params: [...(nameHay ? wordParams : []), ...wordParams, limit],
  };
}

export function globalSearch(
  db: Db,
  query: string,
  resources: readonly SearchResource[] = SEARCH_RESOURCES,
  maxResults: number = DEFAULT_MAX_RESULTS,
): SearchResult[] {
  const words = searchWords(query);
  const limit = Math.min(maxResults, MAX_RESULTS_CAP);
  if (words.length === 0 || limit < 1) return [];
  const wanted = SEARCH_RESOURCES.filter((r) => resources.includes(r));
  if (wanted.length === 0) return [];
  const parts = wanted.map((r) => branch(r, words, limit));
  const sql = `select resource, record_id, title, subtitle, contact_id, deal_id, date, content
    from (${parts.map((p) => p.sql).join(" union all ")})
    order by rank desc, date desc`;
  return db
    .prepare(sql)
    .all(...parts.flatMap((p) => p.params)) as SearchResult[];
}
