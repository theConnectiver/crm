import http from "node:http";
import type { AddressInfo } from "node:net";

// In-memory fake of the Stalwart JMAP Mail endpoints the CRM reads and writes
// with the administration key and a target `accountId` (V1 B(a)):
// `GET /jmap/session`, `POST /jmap` with Mailbox/get, Email/query|get|set, and
// `GET /jmap/download/<account>/<blob>/<name>`. It never talks to a real server.

type Json = Record<string, unknown>;
type Mailbox = Json & { id: string };
type Email = Json & { id: string; mailboxIds: Record<string, boolean> };

export type MailAccountSeed = {
  mailboxes: Mailbox[];
  emails: Email[];
  blobs?: Record<
    string,
    {
      type: string;
      body: string;
      /** Binary content (base64); wins over `body`. */
      base64?: string;
      bytes?: Buffer;
      status?: number;
    }
  >;
  /** JMAP identities (`Identity/get`): the addresses the account may send from. */
  identities?: Json[];
  /** The address that delivers into this account's Inbox when a message is submitted. */
  address?: string;
  /** Calendar events (`CalendarEvent/query|get`, `filter.uid` only); absent means no calendar. */
  calendarEvents?: { id: string; uid: string; sequence?: number }[];
  /** The VacationResponse singleton (SV-Settings); absent means an empty, disabled one. */
  vacation?: Json;
  /** Sieve scripts (`SieveScript/*`, RFC 9661); one at most is active. */
  sieve?: { id: string; name: string; blobId: string; isActive: boolean }[];
};

/** A message handed to `EmailSubmission/set`, for the tests to inspect. */
export type Submission = {
  accountId: string;
  emailId: string;
  identityId: string;
  envelope: Json;
  /** The stored email at the moment of submission (its headers and parts). */
  email: Json;
};

export const FAKE_MAIL_KEY = "mail-key-Pq4.v8_Wn2+secretvalue/Yy=";

/** Two accounts with different folders and messages, to prove they stay apart. */
export const defaultMailAccounts = (): Record<string, MailAccountSeed> => ({
  "acc-a": {
    address: "a@example.test",
    identities: [
      {
        id: "a-id1",
        name: "Account A",
        email: "a@example.test",
        textSignature: "",
        htmlSignature: "",
      },
      {
        id: "a-id2",
        name: "Sales",
        email: "sales@example.test",
        textSignature: "",
        htmlSignature: "<p>The sales team</p>",
      },
    ],
    mailboxes: [
      {
        id: "a-inbox",
        name: "Inbox",
        parentId: null,
        role: "inbox",
        sortOrder: 1,
        totalEmails: 2,
        unreadEmails: 1,
        isSubscribed: true,
      },
      {
        id: "a-sent",
        name: "Sent",
        parentId: null,
        role: "sent",
        sortOrder: 2,
        totalEmails: 0,
        unreadEmails: 0,
        isSubscribed: true,
      },
    ],
    emails: [
      {
        id: "a-m1",
        mailboxIds: { "a-inbox": true },
        keywords: {},
        subject: "Quote for A",
        receivedAt: "2026-11-20T10:00:00Z",
        preview: "Hello from A",
        blobId: "a-blob1",
      },
      {
        id: "a-m2",
        mailboxIds: { "a-inbox": true },
        keywords: { $seen: true },
        subject: "Invoice for A",
        receivedAt: "2026-11-21T10:00:00Z",
        preview: "Second",
        blobId: "a-blob2",
      },
    ],
    blobs: {
      "a-blob1": { type: "message/rfc822", body: "Subject: Quote\r\n" },
    },
  },
  "acc-b": {
    address: "b@example.test",
    identities: [
      {
        id: "b-id1",
        name: "Account B",
        email: "b@example.test",
        textSignature: "",
        htmlSignature: "",
      },
    ],
    mailboxes: [
      {
        id: "b-inbox",
        name: "Inbox",
        parentId: null,
        role: "inbox",
        sortOrder: 1,
        totalEmails: 1,
        unreadEmails: 1,
        isSubscribed: true,
      },
      {
        id: "b-clients",
        name: "Clients",
        parentId: "b-inbox",
        role: null,
        sortOrder: 5,
        totalEmails: 0,
        unreadEmails: 0,
        isSubscribed: false,
      },
    ],
    emails: [
      {
        id: "b-m1",
        mailboxIds: { "b-inbox": true },
        keywords: {},
        subject: "Private to B",
        receivedAt: "2026-11-22T10:00:00Z",
        preview: "Only B",
        blobId: "b-blob1",
      },
    ],
    blobs: { "b-blob1": { type: "text/plain", body: "secret of B" } },
  },
});

function applyPatch(e: Email, patch: Json): void {
  for (const [path, value] of Object.entries(patch)) {
    const [root, leaf] = path.split("/") as [string, string | undefined];
    const bag = e[root] as Record<string, unknown>;
    if (leaf === undefined) e[root] = value;
    else if (value === null) delete bag[leaf];
    else bag[leaf] = value;
  }
}

/** The leaf parts of a created email that point at a blob (the attachments). */
function collectFiles(part: Json | undefined): Json[] {
  if (!part) return [];
  const subs = (part.subParts ?? []) as Json[];
  return [
    ...(typeof part.blobId === "string" ? [part] : []),
    ...subs.flatMap((p) => collectFiles(p)),
  ];
}

export type MailRequest = {
  method: string;
  url: string;
  hasAuthorization: boolean;
  body: unknown;
};

export async function startFakeMailServer(
  options: {
    key?: string;
    accounts?: Record<string, MailAccountSeed>;
    /** Extra Stalwart accounts with no mailbox seed, listed by `x:Account`. */
    directory?: { id: string; email: string }[];
    /** Capture of the accountIds that were asked, for isolation checks. */
    hostname?: string;
  } = {},
) {
  const key = options.key ?? FAKE_MAIL_KEY;
  const accounts = structuredClone(options.accounts ?? defaultMailAccounts());
  const requests: MailRequest[] = [];
  let authFailures = 0;
  let nextFolder = 1;
  let nextId = 1;
  const faults: number[] = [];
  /** Accounts whose JMAP calls answer 500 (one broken mailbox among healthy ones). */
  const brokenAccounts = new Set<string>();
  const submissions: Submission[] = [];
  /** Submission failure types to answer, one per call (for example `forbiddenFrom`). */
  const submissionFailures: string[] = [];
  const uploadsByAccount = new Map<string, number>();

  /** Methods that fail (a JMAP method error) once a submission has gone through. */
  const failAfterSubmission = new Set<string>();
  /** Mailbox/set create failures to answer, one per call: a set-error type, or "method" for a method error. */
  const mailboxCreateFailures: string[] = [];

  /**
   * The account directory the administration API (`x:Account/query|get`) lists:
   * every seeded account that has an address, plus `directory` entries that
   * have a mailbox seed or none (a Stalwart account the CRM never adopted).
   */
  const directory = () => [
    ...Object.entries(accounts)
      .filter(([, a]) => a.address)
      .map(([id, a]) => ({ id, email: a.address! })),
    ...(options.directory ?? []),
  ];

  function call(method: string, args: Json): [string, Json] {
    if (method === "x:Account/query") {
      const ids = directory().map((d) => d.id);
      return [
        method,
        { queryState: "d1", position: 0, ids, total: ids.length },
      ];
    }
    if (method === "x:Account/get") {
      const wanted = args.ids as string[] | null;
      const list = directory()
        .filter((d) => !wanted || wanted.includes(d.id))
        .map((d) => ({
          "@type": "User",
          id: d.id,
          name: d.email.split("@")[0],
          emailAddress: d.email,
        }));
      return [method, { state: "d1", list, notFound: [] }];
    }
    if (submissions.length > 0 && failAfterSubmission.has(method)) {
      return ["error", { type: "serverFail", description: "injected" }];
    }
    const account = accounts[args.accountId as string];
    if (!account) return ["error", { type: "accountNotFound" }];
    if (method === "CalendarEvent/query" && account.calendarEvents) {
      const uid = (args.filter as Json | undefined)?.uid;
      const ids = account.calendarEvents
        .filter((e) => uid === undefined || e.uid === uid)
        .map((e) => e.id);
      return [
        method,
        { accountId: args.accountId, ids, total: ids.length, position: 0 },
      ];
    }
    if (method === "CalendarEvent/get" && account.calendarEvents) {
      const wanted = new Set(args.ids as string[]);
      const list = account.calendarEvents.filter((e) => wanted.has(e.id));
      return [
        method,
        { accountId: args.accountId, state: "c1", list, notFound: [] },
      ];
    }
    if (method === "Mailbox/get") {
      const props = args.properties as string[] | undefined;
      const counted = account.mailboxes.map((m) => {
        const inBox = account.emails.filter((e) => e.mailboxIds[m.id]);
        return {
          ...m,
          totalEmails: inBox.length,
          unreadEmails: inBox.filter(
            (e) => !(e.keywords as Record<string, boolean>)?.$seen,
          ).length,
        };
      });
      const list = counted.map((m) =>
        props
          ? (Object.fromEntries(
              Object.entries(m).filter(([k]) => props.includes(k)),
            ) as Json)
          : m,
      );
      return [
        method,
        { accountId: args.accountId, state: "m1", list, notFound: [] },
      ];
    }
    if (method === "Email/query") {
      const filter = (args.filter ?? {}) as Json;
      let found = account.emails.filter(
        (e) => !filter.inMailbox || e.mailboxIds[filter.inMailbox as string],
      );
      if (typeof filter.after === "string") {
        // RFC 8621: on or after this instant.
        const since = Date.parse(filter.after);
        found = found.filter((e) => Date.parse(String(e.receivedAt)) >= since);
      }
      if (typeof filter.before === "string") {
        const until = Date.parse(filter.before);
        found = found.filter((e) => Date.parse(String(e.receivedAt)) < until);
      }
      if (filter.hasAttachment === true) {
        found = found.filter((e) => e.hasAttachment === true);
      }
      if (typeof filter.notKeyword === "string") {
        const k = filter.notKeyword;
        found = found.filter(
          (e) => (e.keywords as Json | undefined)?.[k] !== true,
        );
      }
      if (typeof filter.hasKeyword === "string") {
        const k = filter.hasKeyword;
        found = found.filter(
          (e) => (e.keywords as Json | undefined)?.[k] === true,
        );
      }
      if (typeof filter.from === "string") {
        const n = filter.from.toLowerCase();
        found = found.filter((e) =>
          ((e.from as Json[] | undefined) ?? []).some((a) =>
            `${a.name ?? ""} ${a.email ?? ""}`.toLowerCase().includes(n),
          ),
        );
      }
      if (typeof filter.subject === "string") {
        const n = filter.subject.toLowerCase();
        found = found.filter((e) =>
          String(e.subject).toLowerCase().includes(n),
        );
      }
      // RFC 8621 from/to/cc: substring of the header's addresses, OR-combined.
      if (filter.operator === "OR" && Array.isArray(filter.conditions)) {
        const conds = filter.conditions as Json[];
        const has = (e: Email, p: string, needle: string) =>
          ((e[p] as Json[] | undefined) ?? []).some((a) =>
            String(a.email).toLowerCase().includes(needle.toLowerCase()),
          );
        found = found.filter((e) =>
          conds.some((c) =>
            (["from", "to", "cc"] as const).some(
              (p) => typeof c[p] === "string" && has(e, p, c[p]),
            ),
          ),
        );
      }
      if (typeof filter.text === "string") {
        const needle = filter.text.toLowerCase();
        found = found.filter((e) =>
          String(e.subject).toLowerCase().includes(needle),
        );
      }
      const [sort] = (args.sort as Json[] | undefined) ?? [];
      const property = (sort?.property as string | undefined) ?? "receivedAt";
      const dir = sort?.isAscending === true ? 1 : -1;
      const key = (e: Email) =>
        property === "from"
          ? String(((e.from as Json[] | undefined)?.[0]?.email as string) ?? "")
          : property === "size"
            ? Number(e.size ?? 0)
            : String(e[property] ?? "");
      found = [...found].sort((x, y) => {
        const a = key(x);
        const b = key(y);
        return (a < b ? -1 : a > b ? 1 : 0) * dir;
      });
      const position = (args.position as number | undefined) ?? 0;
      const limit = (args.limit as number | undefined) ?? 50;
      return [
        method,
        {
          accountId: args.accountId,
          queryState: "q1",
          canCalculateChanges: false,
          position,
          ids: found.slice(position, position + limit).map((e) => e.id),
          total: found.length,
        },
      ];
    }
    if (method === "Email/get") {
      const ids = args.ids as string[];
      const props = args.properties as string[] | undefined;
      const list: Json[] = [];
      const notFound: string[] = [];
      for (const id of ids) {
        const e = account.emails.find((x) => x.id === id);
        if (!e) notFound.push(id);
        else {
          list.push(
            props
              ? Object.fromEntries(
                  Object.entries(e).filter(
                    ([k]) => k === "id" || props.includes(k),
                  ),
                )
              : e,
          );
        }
      }
      return [
        method,
        { accountId: args.accountId, state: "e1", list, notFound },
      ];
    }
    if (method === "Identity/get") {
      return [
        method,
        {
          accountId: args.accountId,
          state: "i1",
          list: account.identities ?? [],
          notFound: [],
        },
      ];
    }
    if (method === "Identity/set") {
      const updated: Record<string, Json | null> = {};
      const notUpdated: Record<string, Json> = {};
      for (const [id, patch] of Object.entries((args.update ?? {}) as Json)) {
        const found = account.identities?.find((i) => i.id === id);
        if (!found) notUpdated[id] = { type: "notFound" };
        else {
          Object.assign(found, patch as Json);
          updated[id] = null;
        }
      }
      return [
        method,
        {
          accountId: args.accountId,
          oldState: "i1",
          newState: "i2",
          updated,
          notUpdated,
        },
      ];
    }
    if (method === "VacationResponse/get") {
      account.vacation ??= {
        id: "singleton",
        isEnabled: false,
        fromDate: null,
        toDate: null,
        subject: null,
        textBody: null,
        htmlBody: null,
      };
      return [
        method,
        {
          accountId: args.accountId,
          state: "v1",
          list: [account.vacation],
          notFound: [],
        },
      ];
    }
    if (method === "VacationResponse/set") {
      const update = (args.update ?? {}) as Record<string, Json>;
      const patch = update.singleton;
      const updated: Record<string, Json | null> = {};
      const notUpdated: Record<string, Json> = {};
      for (const id of Object.keys(update)) {
        if (id !== "singleton") notUpdated[id] = { type: "notFound" };
      }
      if (patch) {
        account.vacation = {
          ...(account.vacation ?? { id: "singleton" }),
          ...patch,
        };
        updated.singleton = null;
      }
      return [
        method,
        {
          accountId: args.accountId,
          oldState: "v1",
          newState: "v2",
          updated,
          notUpdated,
        },
      ];
    }
    if (method === "SieveScript/get") {
      const all = account.sieve ?? [];
      const ids = args.ids as string[] | null;
      return [
        method,
        {
          accountId: args.accountId,
          state: "s1",
          list: ids ? all.filter((x) => ids.includes(x.id)) : all,
          notFound: ids
            ? ids.filter((id) => !all.some((x) => x.id === id))
            : [],
        },
      ];
    }
    if (method === "SieveScript/validate") {
      const blob = account.blobs?.[args.blobId as string];
      const bad = !blob || /SYNTAX-ERROR/.test(blob.body);
      return [
        method,
        {
          accountId: args.accountId,
          error: bad
            ? { type: "invalidSieve", description: "line 1: syntax error" }
            : null,
        },
      ];
    }
    if (method === "SieveScript/set") {
      const scripts = (account.sieve ??= []);
      const created: Record<string, Json> = {};
      const notCreated: Record<string, Json> = {};
      const updated: Record<string, Json | null> = {};
      const notUpdated: Record<string, Json> = {};
      const destroyed: string[] = [];
      const notDestroyed: Record<string, Json> = {};
      const refs: Record<string, string> = {};
      for (const [cid, raw] of Object.entries(
        (args.create ?? {}) as Record<string, Json>,
      )) {
        if (scripts.some((x) => x.name === raw.name)) {
          notCreated[cid] = { type: "alreadyExists" };
          continue;
        }
        const id = `${args.accountId}-s${nextId++}`;
        scripts.push({
          id,
          name: String(raw.name),
          blobId: String(raw.blobId),
          isActive: false,
        });
        refs[`#${cid}`] = id;
        created[cid] = { id };
      }
      for (const [id, patch] of Object.entries(
        (args.update ?? {}) as Record<string, Json>,
      )) {
        const found = scripts.find((x) => x.id === id);
        if (!found) notUpdated[id] = { type: "notFound" };
        else {
          Object.assign(found, patch);
          updated[id] = null;
        }
      }
      for (const id of (args.destroy ?? []) as string[]) {
        const index = scripts.findIndex((x) => x.id === id);
        if (index < 0) notDestroyed[id] = { type: "notFound" };
        else if (
          scripts[index]!.isActive &&
          args.onSuccessDeactivateScript !== true
        )
          notDestroyed[id] = { type: "scriptIsActive" };
        else {
          scripts.splice(index, 1);
          destroyed.push(id);
        }
      }
      const failed =
        Object.keys({ ...notCreated, ...notUpdated, ...notDestroyed }).length >
        0;
      if (!failed) {
        if (args.onSuccessDeactivateScript === true) {
          for (const x of scripts) x.isActive = false;
        }
        const target = args.onSuccessActivateScript as string | undefined;
        if (target) {
          const id = refs[target] ?? target;
          for (const x of scripts) x.isActive = x.id === id;
        }
      }
      return [
        method,
        {
          accountId: args.accountId,
          oldState: "s1",
          newState: "s2",
          created,
          notCreated,
          updated,
          notUpdated,
          destroyed,
          notDestroyed,
        },
      ];
    }
    if (method === "EmailSubmission/set") {
      const created: Record<string, Json> = {};
      const notCreated: Record<string, Json> = {};
      for (const [key, raw] of Object.entries(
        (args.create ?? {}) as Record<string, Json>,
      )) {
        const email = account.emails.find((e) => e.id === raw.emailId);
        const identity = (account.identities ?? []).find(
          (i) => i.id === raw.identityId,
        );
        const envelope = (raw.envelope ?? {}) as Json;
        const mailFrom = String(
          ((envelope.mailFrom ?? {}) as Json).email ?? "",
        );
        const forced = submissionFailures.shift();
        if (forced) {
          notCreated[key] = { type: forced };
          continue;
        }
        if (!email) {
          notCreated[key] = {
            type: "invalidProperties",
            properties: ["emailId"],
          };
          continue;
        }
        if (!identity || identity.email !== mailFrom) {
          notCreated[key] = { type: "forbiddenFrom" };
          continue;
        }
        const id = `sub${nextId++}`;
        created[key] = { id };
        submissions.push({
          accountId: String(args.accountId),
          emailId: email.id,
          identityId: String(raw.identityId),
          envelope: structuredClone(envelope),
          email: structuredClone(email),
        });
        // Deliver a copy, without any Bcc header, to every local recipient.
        const rcpt = ((envelope.rcptTo ?? []) as Json[]).map((r) =>
          String(r.email).toLowerCase(),
        );
        for (const [otherId, other] of Object.entries(accounts)) {
          if (!other.address || !rcpt.includes(other.address.toLowerCase())) {
            continue;
          }
          const inbox = other.mailboxes.find((m) => m.role === "inbox");
          if (!inbox) continue;
          const copy = structuredClone(email) as Email;
          delete copy.bcc;
          copy.id = `${otherId}-in${nextId++}`;
          copy.mailboxIds = { [inbox.id]: true };
          copy.keywords = {};
          copy.receivedAt = "2026-11-30T12:00:00Z";
          copy.preview = String(email.subject ?? "");
          const files = (copy.attachments ?? []) as Json[];
          other.blobs ??= {};
          for (const f of files) {
            const own = account.blobs?.[String(f.blobId)];
            if (own) {
              const blobId = `${otherId}-copy${nextId++}`;
              other.blobs[blobId] = {
                ...own,
                bytes: own.bytes ? Buffer.from(own.bytes) : undefined,
              };
              f.blobId = blobId;
            }
          }
          other.emails.push(copy);
        }
        // onSuccessUpdateEmail, keyed by "#<creation id>".
        const patch = (
          (args.onSuccessUpdateEmail ?? {}) as Record<string, Json>
        )[`#${key}`];
        if (patch) applyPatch(email, patch);
      }
      return [
        method,
        {
          accountId: args.accountId,
          oldState: "s1",
          newState: "s2",
          created,
          notCreated,
        },
      ];
    }
    if (method === "Thread/get") {
      const list: Json[] = [];
      const notFound: string[] = [];
      for (const id of args.ids as string[]) {
        const emailIds = account.emails
          .filter((e) => e.threadId === id)
          .map((e) => e.id);
        if (emailIds.length === 0) notFound.push(id);
        else list.push({ id, emailIds });
      }
      return [
        method,
        { accountId: args.accountId, state: "t1", list, notFound },
      ];
    }
    if (method === "Email/set") {
      const created: Record<string, Json> = {};
      const notCreated: Record<string, Json> = {};
      for (const [key, raw] of Object.entries(
        (args.create ?? {}) as Record<string, Json>,
      )) {
        const files = collectFiles(raw.bodyStructure as Json | undefined);
        const missing = files.find((f) => !account.blobs?.[String(f.blobId)]);
        if (missing) {
          notCreated[key] = {
            type: "blobNotFound",
            description: "Blob not found",
          };
          continue;
        }
        const values = (raw.bodyValues ?? {}) as Record<string, Json>;
        const id = `${args.accountId}-new${nextId++}`;
        const stored: Email = {
          ...(structuredClone(raw) as Json),
          id,
          mailboxIds: raw.mailboxIds as Record<string, boolean>,
          messageId: [`${id}@fixture.test`],
          htmlBody: [{ partId: "html", type: "text/html" }],
          textBody: [{ partId: "text", type: "text/plain" }],
          bodyValues: structuredClone(values),
          attachments: files.map((f) => ({
            blobId: f.blobId,
            name: f.name,
            type: f.type,
            size:
              account.blobs?.[String(f.blobId)]?.bytes?.length ??
              Buffer.byteLength(account.blobs?.[String(f.blobId)]?.body ?? ""),
          })),
          preview: String(values.text?.value ?? "").slice(0, 100),
          receivedAt: "2026-11-30T11:00:00Z",
        };
        delete stored.bodyStructure;
        account.emails.push(stored);
        created[key] = { id };
      }
      const updated: Record<string, null> = {};
      const notUpdated: Record<string, Json> = {};
      for (const [id, patch] of Object.entries(
        (args.update ?? {}) as Record<string, Json>,
      )) {
        const e = account.emails.find((x) => x.id === id);
        if (!e) {
          notUpdated[id] = { type: "notFound" };
          continue;
        }
        const unknownBox = Object.keys(patch).find(
          (path) =>
            path.startsWith("mailboxIds/") &&
            patch[path] === true &&
            !account.mailboxes.some((m) => m.id === path.split("/")[1]),
        );
        if (unknownBox) {
          notUpdated[id] = {
            type: "invalidProperties",
            properties: [unknownBox],
          };
          continue;
        }
        applyPatch(e, patch);
        updated[id] = null;
      }
      const destroyed: string[] = [];
      const notDestroyed: Record<string, Json> = {};
      for (const id of (args.destroy ?? []) as string[]) {
        const at = account.emails.findIndex((x) => x.id === id);
        if (at < 0) notDestroyed[id] = { type: "notFound" };
        else {
          account.emails.splice(at, 1);
          destroyed.push(id);
        }
      }
      return [
        method,
        {
          accountId: args.accountId,
          oldState: "e1",
          newState: "e2",
          created,
          notCreated,
          updated,
          notUpdated,
          destroyed,
          notDestroyed,
        },
      ];
    }
    if (method === "Mailbox/set") {
      if (
        args.create &&
        mailboxCreateFailures.length > 0 &&
        mailboxCreateFailures[0] === "method"
      ) {
        mailboxCreateFailures.shift();
        return ["error", { type: "serverFail", description: "injected" }];
      }
      const created: Record<string, Json> = {};
      const notCreated: Record<string, Json> = {};
      const updated: Record<string, null> = {};
      const notUpdated: Record<string, Json> = {};
      const destroyed: string[] = [];
      const notDestroyed: Record<string, Json> = {};
      const taken = (name: string, parentId: unknown, except?: string) =>
        account.mailboxes.some(
          (m) =>
            m.id !== except &&
            m.name === name &&
            (m.parentId ?? null) === (parentId ?? null),
        );
      for (const [key, raw] of Object.entries(
        (args.create ?? {}) as Record<string, Json>,
      )) {
        const forcedCreate = mailboxCreateFailures.shift();
        if (forcedCreate) {
          notCreated[key] = { type: forcedCreate };
        } else if (typeof raw.name !== "string" || raw.name === "") {
          notCreated[key] = { type: "invalidProperties", properties: ["name"] };
        } else if (taken(raw.name, raw.parentId)) {
          notCreated[key] = {
            type: "invalidProperties",
            description: "A folder with this name already exists.",
          };
        } else {
          const id = `${args.accountId}-f${nextFolder++}`;
          account.mailboxes.push({
            id,
            name: raw.name,
            parentId: (raw.parentId as string | null) ?? null,
            role: typeof raw.role === "string" ? raw.role : null,
            sortOrder: 10,
            isSubscribed: true,
          });
          created[key] = { id };
        }
      }
      for (const [id, patch] of Object.entries(
        (args.update ?? {}) as Record<string, Json>,
      )) {
        const box = account.mailboxes.find((m) => m.id === id);
        if (!box) notUpdated[id] = { type: "notFound" };
        else {
          Object.assign(box, patch);
          updated[id] = null;
        }
      }
      for (const id of (args.destroy ?? []) as string[]) {
        const at = account.mailboxes.findIndex((m) => m.id === id);
        if (at < 0) notDestroyed[id] = { type: "notFound" };
        else if (account.emails.some((e) => e.mailboxIds[id])) {
          notDestroyed[id] = {
            type: "mailboxHasEmail",
            description: "Mailbox is not empty.",
          };
        } else {
          account.mailboxes.splice(at, 1);
          destroyed.push(id);
        }
      }
      return [
        method,
        {
          accountId: args.accountId,
          oldState: "m1",
          newState: "m2",
          created,
          notCreated,
          updated,
          notUpdated,
          destroyed,
          notDestroyed,
        },
      ];
    }
    return ["error", { type: "unknownMethod", description: method }];
  }

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      const upload = /^\/jmap\/upload\/([^/]+)\/$/.exec(req.url ?? "");
      const text = upload ? "" : raw.toString("utf8");
      const body = text ? (JSON.parse(text) as Json) : null;
      const given = req.headers.authorization;
      requests.push({
        method: req.method ?? "",
        url: req.url ?? "",
        hasAuthorization: given !== undefined,
        body,
      });
      const send = (status: number, payload: unknown, type?: string) => {
        res.writeHead(status, {
          "content-type": type ?? "application/json",
        });
        res.end(
          typeof payload === "string" || Buffer.isBuffer(payload)
            ? payload
            : JSON.stringify(payload),
        );
      };
      const fault = faults.shift();
      if (fault !== undefined) return send(fault, { error: "injected" });
      if (given !== `Bearer ${key}`) {
        authFailures += 1;
        return send(401, {});
      }
      if (req.method === "GET" && req.url === "/jmap/session") {
        return send(200, {
          capabilities: {
            "urn:ietf:params:jmap:core": {},
            "urn:ietf:params:jmap:mail": {},
          },
          accounts: { admin: { name: "admin" } },
          primaryAccounts: {},
          apiUrl: "https://mail.cosmohpi.com/jmap/",
          state: "st1",
        });
      }
      if (req.method === "POST" && upload) {
        const account = accounts[upload[1]!];
        if (!account) return send(404, {});
        const blobId = `${upload[1]}-up${nextId++}`;
        const type = String(req.headers["content-type"] ?? "");
        account.blobs ??= {};
        account.blobs[blobId] = {
          type,
          // latin1 keeps one char per byte, so the size and the bytes survive.
          body: raw.toString("latin1"),
          bytes: raw,
        };
        uploadsByAccount.set(
          upload[1]!,
          (uploadsByAccount.get(upload[1]!) ?? 0) + 1,
        );
        return send(201, {
          accountId: upload[1],
          blobId,
          type,
          size: raw.length,
        });
      }
      if (req.method === "POST" && req.url === "/jmap" && body) {
        const [method, args, id] = (
          body.methodCalls as [string, Json, string][]
        )[0]!;
        if (brokenAccounts.has(String(args.accountId))) {
          return send(500, { error: "injected" });
        }
        const [name, answer] = call(method, args);
        return send(200, {
          sessionState: "st1",
          methodResponses: [[name, answer, id]],
        });
      }
      const download = /^\/jmap\/download\/([^/]+)\/([^/]+)\/[^/]+$/.exec(
        req.url ?? "",
      );
      if (req.method === "GET" && download) {
        const blob = accounts[download[1]!]?.blobs?.[download[2]!];
        if (!blob) return send(404, {});
        if (blob.status) return send(blob.status, {});
        if (blob.bytes) {
          res.writeHead(200, { "content-type": blob.type });
          return res.end(blob.bytes);
        }
        return send(
          200,
          blob.base64 !== undefined
            ? Buffer.from(blob.base64, "base64")
            : blob.body,
          blob.type,
        );
      }
      return send(404, {});
    });
  });

  const host = options.hostname ?? "127.0.0.1";
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  const { port } = server.address() as AddressInfo;

  return {
    key,
    origin: `http://${host}:${port}`,
    requests,
    get authFailures() {
      return authFailures;
    },
    /** Account ids the CRM asked about in JMAP calls. */
    get accountsAsked() {
      return requests.flatMap((r) => {
        const calls = (r.body as { methodCalls?: [string, Json][] } | null)
          ?.methodCalls;
        return calls?.map(([, args]) => String(args.accountId)) ?? [];
      });
    },
    /** Messages handed to EmailSubmission/set, in order. */
    submissions,
    /** The stored state of an account (emails, blobs), for assertions. */
    account: (id: string) => accounts[id]!,
    /** Make the next submissions fail with these JMAP set-error types. */
    failSubmission(...types: string[]) {
      submissionFailures.push(...types);
    },
    get uploads() {
      return uploadsByAccount;
    },
    /** After the first submission, answer these methods with a method error. */
    failAfterSubmission(...methods: string[]) {
      for (const method of methods) failAfterSubmission.add(method);
    },
    /** Make every JMAP call for these accounts answer 500, until `healAccount`. */
    breakAccount(id: string) {
      brokenAccounts.add(id);
    },
    healAccount(id: string) {
      brokenAccounts.delete(id);
    },
    /** Make the next Mailbox/set creations fail: set-error types, or "method" for a method error. */
    failMailboxCreate(...types: string[]) {
      mailboxCreateFailures.push(...types);
    },
    fail(...statuses: number[]) {
      faults.push(...statuses);
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export type FakeMailServer = Awaited<ReturnType<typeof startFakeMailServer>>;
