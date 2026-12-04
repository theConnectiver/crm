// Resolve an e-mail address to the CRM context of the signed-in user (I3).
// CRM records are shared by default (PRD D4: everyone sees everything), so the
// contact, company, open deals and open tasks need no per-user filter. Mail
// and calendar are per account: they are read from the caller's own account
// only (the account id is the Actor's subject), never from one named by the
// request, and never with a body.

import type { Db } from "../../db/open.ts";
import { listEvents, type CalendarEvent } from "../../calendar/jmap.ts";
import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import { getEmails } from "../jmap/email.ts";

export const MAX_EXCHANGES = 5;
const MAX_THREAD_MAILS = 50;
const MAX_RECIPIENTS = 100;
/** Look-ahead for the next appointment. */
const HORIZON_MS = 365 * 86_400_000;
/** Extra candidates fetched so drafts and look-alike addresses can be dropped. */
const OVER_FETCH = 25;
const CLOSED_STAGES = ["won", "lost"];

export type Exchange = {
  messageId: string;
  subject: string;
  date: string | null;
  direction: "received" | "sent";
};
export type Recipient = {
  name: string | null;
  email: string;
  role: "from" | "to" | "cc";
};

export type PeopleContext = {
  contact?: {
    id: number;
    firstName: string | null;
    lastName: string | null;
    title: string | null;
  };
  company?: { id: number; name: string };
  deals?: { id: number; name: string; stage: string; amount: number | null }[];
  tasks?: {
    id: number;
    text: string | null;
    type: string | null;
    dueDate: string | null;
  }[];
  exchanges?: Exchange[];
  threadRecipients?: Recipient[];
  nextAppointment?: {
    id: string;
    title: string;
    start: string;
    timeZone: string | null;
  };
};

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const lower = (v: unknown): string => str(v).trim().toLowerCase();

function addressList(v: unknown): { name: string | null; email: string }[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isObj).map((a) => ({
    name: typeof a.name === "string" && a.name !== "" ? a.name : null,
    email: str(a.email),
  }));
}

type ContactRow = {
  id: number;
  first_name: string | null;
  last_name: string | null;
  title: string | null;
  company_id: number | null;
};

function findContact(db: Db, address: string): ContactRow | undefined {
  return db
    .prepare(
      `select c.id, c.first_name, c.last_name, c.title, c.company_id
         from contact_refs c
        where exists (
          select 1 from json_each(coalesce(c.email_jsonb, '[]')) e
           where lower(trim(json_extract(e.value, '$.email'))) = ?)
        order by c.id limit 1`,
    )
    .get(address) as ContactRow | undefined;
}

function crmPart(db: Db, address: string): PeopleContext | undefined {
  const c = findContact(db, address);
  if (!c) return undefined;
  const out: PeopleContext = {
    contact: {
      id: c.id,
      firstName: c.first_name,
      lastName: c.last_name,
      title: c.title,
    },
  };
  if (c.company_id !== null) {
    const company = db
      .prepare("select id, name from companies where id = ?")
      .get(c.company_id) as { id: number; name: string } | undefined;
    if (company) out.company = company;
  }
  const marks = CLOSED_STAGES.map(() => "?").join(", ");
  const deals = db
    .prepare(
      `select id, name, stage, amount from deals
        where archived_at is null and stage not in (${marks})
          and ((? is not null and company_id = ?)
               or exists (select 1 from json_each(coalesce(contact_ids, '[]')) j
                           where j.value = ?))
        order by updated_at desc, id desc limit 50`,
    )
    .all(...CLOSED_STAGES, c.company_id, c.company_id, c.id) as {
    id: number;
    name: string;
    stage: string;
    amount: number | null;
  }[];
  out.deals = deals;
  const tasks = db
    .prepare(
      `select id, text, type, due_date from tasks
        where contact_id = ? and done_date is null
        order by due_date is null, due_date, id limit 50`,
    )
    .all(c.id) as {
    id: number;
    text: string | null;
    type: string | null;
    due_date: string | null;
  }[];
  out.tasks = tasks.map((t) => ({
    id: t.id,
    text: t.text,
    type: t.type,
    dueDate: t.due_date,
  }));
  return out;
}

/** Last exchanges with the address in the caller's mailbox: header data only. */
async function exchangesWith(
  admin: StalwartAdminClient,
  accountId: string,
  address: string,
): Promise<Exchange[]> {
  const answer = await admin.mail("Email/query", {
    accountId,
    filter: {
      operator: "OR",
      conditions: [{ from: address }, { to: address }, { cc: address }],
    },
    sort: [{ property: "receivedAt", isAscending: false }],
    position: 0,
    limit: MAX_EXCHANGES + OVER_FETCH,
  });
  const ids = Array.isArray(answer.ids)
    ? answer.ids.filter((i): i is string => typeof i === "string")
    : [];
  const rows = await getEmails(admin, accountId, ids, [
    "id",
    "from",
    "to",
    "cc",
    "subject",
    "receivedAt",
    "keywords",
  ]);
  const byId = new Map(rows.map((r) => [str(r.id), r]));
  const out: Exchange[] = [];
  for (const id of ids) {
    const e = byId.get(id);
    if (!e) continue;
    if (isObj(e.keywords) && e.keywords["$draft"] === true) continue;
    const fromMe = addressList(e.from).some((a) => lower(a.email) === address);
    const toOrCc = [...addressList(e.to), ...addressList(e.cc)].some(
      (a) => lower(a.email) === address,
    );
    // The server filter is a substring match: keep exact addresses only.
    if (!fromMe && !toOrCc) continue;
    out.push({
      messageId: id,
      subject: str(e.subject).slice(0, 300),
      date: typeof e.receivedAt === "string" ? e.receivedAt : null,
      direction: fromMe ? "received" : "sent",
    });
    if (out.length === MAX_EXCHANGES) break;
  }
  return out;
}

/** From, To and Cc of every message of the thread of `messageId` (own account). */
async function threadRecipients(
  admin: StalwartAdminClient,
  accountId: string,
  messageId: string,
): Promise<Recipient[]> {
  const [head] = await getEmails(admin, accountId, [messageId], ["threadId"]);
  const threadId = head && str(head.threadId);
  let ids = [messageId];
  if (threadId) {
    const t = await admin.mail("Thread/get", { accountId, ids: [threadId] });
    const first = Array.isArray(t.list) ? t.list[0] : undefined;
    if (isObj(first) && Array.isArray(first.emailIds)) {
      ids = first.emailIds
        .filter((i): i is string => typeof i === "string")
        .slice(0, MAX_THREAD_MAILS);
    }
  }
  const rows = await getEmails(admin, accountId, ids, ["from", "to", "cc"]);
  const seen = new Set<string>();
  const out: Recipient[] = [];
  for (const row of rows) {
    for (const role of ["from", "to", "cc"] as const) {
      for (const a of addressList(row[role])) {
        const key = lower(a.email);
        if (key === "" || seen.has(key)) continue;
        seen.add(key);
        out.push({ name: a.name, email: a.email, role });
      }
    }
  }
  return out.slice(0, MAX_RECIPIENTS);
}

const isGuest = (e: CalendarEvent, address: string): boolean =>
  isObj(e.participants) &&
  Object.values(e.participants).some(
    (p) => isObj(p) && lower(p.email) === address,
  );

async function nextAppointment(
  admin: StalwartAdminClient,
  accountId: string,
  address: string,
  now: number,
): Promise<PeopleContext["nextAppointment"]> {
  const { events } = await listEvents(admin, accountId, {
    after: new Date(now).toISOString(),
    before: new Date(now + HORIZON_MS).toISOString(),
    position: 0,
    limit: 200,
  });
  const e = events.find((x) => x.status !== "cancelled" && isGuest(x, address));
  if (!e || typeof e.start !== "string") return undefined;
  return {
    id: e.id,
    title: str(e.title).slice(0, 300),
    start: e.start,
    timeZone: typeof e.timeZone === "string" ? e.timeZone : null,
  };
}

export async function resolvePeople(
  db: Db,
  admin: StalwartAdminClient,
  accountId: string,
  input: { address: string; messageId?: string },
  now: number = Date.now(),
): Promise<PeopleContext> {
  const address = input.address.trim().toLowerCase();
  const crm = crmPart(db, address);
  if (!crm) return {};
  const [exchanges, appointment, recipients] = await Promise.all([
    exchangesWith(admin, accountId, address),
    nextAppointment(admin, accountId, address, now),
    input.messageId
      ? threadRecipients(admin, accountId, input.messageId)
      : Promise.resolve(undefined),
  ]);
  return {
    ...crm,
    exchanges,
    ...(recipients ? { threadRecipients: recipients } : {}),
    ...(appointment ? { nextAppointment: appointment } : {}),
  };
}
