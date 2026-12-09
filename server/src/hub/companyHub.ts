import type { Db } from "../db/open.ts";
import { mailScope } from "../mail/index/mailScope.ts";
import { contactTimeline, KINDS, type TimelineItem } from "./timeline.ts";
import type { TimelineKeys } from "./timelineKeys.ts";

// The company hub (CRM-3, D-H3): linked contacts and deals are shared records;
// mail counts and mail rows come from the caller's own index only, so another
// user's mail never shows up in a count or in the merged timeline.

export const HUB_TIMELINE_LIMIT = 30;

export type HubContact = {
  id: number;
  firstName: string | null;
  lastName: string | null;
  title: string | null;
  mailCount: number;
};
export type HubDeal = {
  id: number;
  name: string;
  stage: string;
  amount: number | null;
  archived: boolean;
};

const addressesOf = (db: Db, contactId: number): string[] =>
  (
    db
      .prepare(
        "select address_norm from contact_addresses where contact_id = ? order by address_norm",
      )
      .all(contactId) as { address_norm: string }[]
  ).map((r) => r.address_norm);

export function companyHub(
  db: Db,
  keys: TimelineKeys,
  userId: number,
  companyId: number,
): {
  contacts: HubContact[];
  deals: HubDeal[];
  mailCount: number;
  items: TimelineItem[];
} | null {
  if (!db.prepare("select 1 from companies where id = ?").get(companyId))
    return null;
  const people = db
    .prepare(
      `select id, first_name, last_name, title from contact_refs
        where company_id = ? order by last_name, first_name, id`,
    )
    .all(companyId) as {
    id: number;
    first_name: string | null;
    last_name: string | null;
    title: string | null;
  }[];
  const scope = mailScope(db);
  const everyAddress = new Set<string>();
  const contacts = people.map((c) => {
    const addresses = addressesOf(db, c.id);
    addresses.forEach((a) => everyAddress.add(a));
    return {
      id: c.id,
      firstName: c.first_name,
      lastName: c.last_name,
      title: c.title,
      mailCount: scope.countByAddresses(userId, addresses),
    };
  });
  const deals = (
    db
      .prepare(
        "select id, name, stage, amount, archived_at from deals where company_id = ? order by name, id",
      )
      .all(companyId) as {
      id: number;
      name: string;
      stage: string;
      amount: number | null;
      archived_at: string | null;
    }[]
  ).map((d) => ({
    id: d.id,
    name: d.name,
    stage: d.stage,
    amount: d.amount,
    archived: d.archived_at !== null,
  }));

  // Each contact's newest page, merged: the newest N of the union are inside
  // the union of each contact's newest N. A deal shared by several contacts
  // appears once.
  const seen = new Set<string>();
  const merged: TimelineItem[] = [];
  for (const c of people) {
    const page = contactTimeline(db, keys, userId, c.id, {
      kinds: KINDS,
      cursor: null,
      limit: HUB_TIMELINE_LIMIT,
    });
    for (const item of page.items) {
      const key = `${item.kind}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }
  merged.sort(
    (a, b) =>
      b.ts - a.ts ||
      (a.kind < b.kind ? 1 : a.kind > b.kind ? -1 : 0) ||
      (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
  );
  return {
    contacts,
    deals,
    mailCount: scope.countByAddresses(userId, [...everyAddress]),
    items: merged.slice(0, HUB_TIMELINE_LIMIT),
  };
}
