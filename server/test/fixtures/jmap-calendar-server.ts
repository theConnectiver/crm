import http from "node:http";
import type { AddressInfo } from "node:net";

// In-memory fake of the Stalwart 1.2.1 JMAP Calendars endpoints as the CRM
// reaches them: the administration key as Bearer, the target `accountId` in
// every call (spike V1, B(a)). Several accounts live side by side. It never
// talks to a real server.
//
// Like the real server (spike V1, B(b)), `CalendarEvent/set` stores the event
// and sends nothing: `sentInvitations` stays empty so a test can say so.
// Only `sendSchedulingMessages: true` on an attendee status change records a
// REPLY in `sentReplies`.
//
// CalDAV (CA4, ADR-013): `PROPFIND` on `/dav/cal/<email>/` lists two collections,
// `default/` (Personal) and the Work one; `PUT` of an .ics stores it and, for each ATTENDEE whose address is
// one of the fixture accounts, copies it into that account's collection and
// records an invitation (a cancelled event records a cancellation). Addresses
// that match no account are recorded in `externalAttendees`: what the real
// server does for them is not observed yet (ADR-013 open question).

type Obj = Record<string, unknown> & { id: string };
type Account = { calendars: Map<string, Obj>; events: Map<string, Obj> };

export type CalendarRequest = {
  method: string;
  url: string;
  hasAuthorization: boolean;
  body: unknown;
};

export const FAKE_CALENDAR_KEY = "cal-key-Hs4.p8_Wq2+secretvalue/Yy=";
export const CALENDARS_CAPABILITY = "urn:ietf:params:jmap:calendars";

const DURATION =
  /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;
const durationMs = (text: unknown): number => {
  const m = typeof text === "string" ? DURATION.exec(text) : null;
  if (!m) return 0;
  const [, w, d, h, min, s] = m.map((x) => Number(x ?? 0));
  return (((w! * 7 + d!) * 24 + h!) * 60 + min!) * 60_000 + s! * 1000;
};
// Local start times are read as UTC: enough for ordering and range tests.
const startMs = (e: Obj) => Date.parse(`${String(e.start)}Z`);

/** A CalDAV resource: the .ics text and its entity tag. */
type DavResource = { text: string; etag: string };
export type DavInvitation = {
  to: string;
  uid: string;
  kind: "invite" | "cancel";
};

const icsValue = (text: string, name: string): string | undefined =>
  new RegExp(`^${name}[:;][^\\r\\n]*`, "mi")
    .exec(text.replace(/\r?\n[ \t]/g, ""))?.[0]
    ?.replace(/^[^:]*:/, "");

export async function startFakeCalendarServer(
  options: {
    key?: string;
    accounts?: string[];
    /** Address of each account; default `<id without "acc-">@example.test`. */
    emails?: Record<string, string>;
    /** Stalwart accounts listed by `x:Account` that have no calendar seed. */
    directory?: { id: string; email: string }[];
    /** DAV path segment of the Work calendar collection (default `<id>-work`, i.e. the JMAP id). */
    workSegment?: (id: string) => string;
  } = {},
) {
  const key = options.key ?? FAKE_CALENDAR_KEY;
  const accounts = new Map<string, Account>();
  const newAccount = (id: string): Account => ({
    calendars: new Map([
      [
        `${id}-cal`,
        { id: `${id}-cal`, name: "Personal", isDefault: true } as Obj,
      ],
      [`${id}-work`, { id: `${id}-work`, name: "Work" } as Obj],
    ]),
    events: new Map(),
  });
  for (const id of options.accounts ?? ["acc-a", "acc-b"]) {
    accounts.set(id, newAccount(id));
  }
  // Directory accounts hold calendars too (a Stalwart mailbox with no CRM row),
  // but they are listed by `x:Account` from the directory entry, not from here.
  const directoryIds = new Set((options.directory ?? []).map((d) => d.id));
  for (const id of directoryIds) {
    if (!accounts.has(id)) accounts.set(id, newAccount(id));
  }
  const emailOf = (id: string) =>
    options.emails?.[id] ?? `${id.replace(/^acc-/, "")}@example.test`;
  const accountOfEmail = new Map(
    [...accounts.keys()].map((id) => [emailOf(id).toLowerCase(), id]),
  );
  // CalDAV store: collection path -> file name -> resource.
  const dav = new Map<string, Map<string, DavResource>>();
  const collectionOf = (id: string) =>
    `/dav/cal/${encodeURIComponent(emailOf(id))}/default/`;
  const workSegment = options.workSegment ?? ((id: string) => `${id}-work`);
  const workCollectionOf = (id: string) =>
    `/dav/cal/${encodeURIComponent(emailOf(id))}/${workSegment(id)}/`;
  for (const id of accounts.keys()) {
    dav.set(collectionOf(id), new Map());
    dav.set(workCollectionOf(id), new Map());
  }
  const davInvitations: DavInvitation[] = [];
  const externalAttendees: { uid: string; email: string }[] = [];
  let etagCounter = 1;
  // One-shot answers to a CalDAV method, e.g. a PUT refused with 400.
  const refusals: { method: string; status: number }[] = [];
  const requests: CalendarRequest[] = [];
  const sentInvitations: unknown[] = [];
  const submissions: { accountId: string; rcptTo: string[] }[] = [];
  const sentReplies: {
    accountId: string;
    uid: string;
    from: string;
    to: string;
    status: string;
  }[] = [];
  let authFailures = 0;
  let nextId = 1;
  // Change log for `CalendarEvent/changes`: one sequence per account.
  const logs = new Map<
    string,
    {
      seq: number;
      floor: number;
      born: Map<string, number>;
      mod: Map<string, number>;
      gone: Map<string, number>;
    }
  >();
  const logOf = (accountId: string) => {
    let l = logs.get(accountId);
    if (!l) {
      l = {
        seq: 0,
        floor: 0,
        born: new Map(),
        mod: new Map(),
        gone: new Map(),
      };
      logs.set(accountId, l);
    }
    return l;
  };
  const touch = (
    accountId: string,
    id: string,
    kind: "new" | "mod" | "gone",
  ) => {
    const l = logOf(accountId);
    l.seq += 1;
    if (kind === "new") l.born.set(id, l.seq);
    if (kind === "gone") l.gone.set(id, l.seq);
    else l.mod.set(id, l.seq);
  };
  const faults: number[] = [];

  function patch(event: Obj, changes: Record<string, unknown>): Obj {
    const next = structuredClone(event) as Record<string, unknown>;
    for (const [path, value] of Object.entries(changes)) {
      // A JMAP patch key is a JSON pointer: `a/b/c` reaches into the objects.
      const keys = path
        .split("/")
        .map((k) => k.replace(/~1/g, "/").replace(/~0/g, "~"));
      let target = next;
      for (const key of keys.slice(0, -1)) {
        target = (target[key] ??= {}) as Record<string, unknown>;
      }
      const last = keys[keys.length - 1]!;
      if (value === null) delete target[last];
      else target[last] = value;
    }
    return next as Obj;
  }

  // With `sendSchedulingMessages: true`, an attendee whose status changed
  // sends a REPLY to the organizer (what Stalwart 1.2.1 does; spike INT-0).
  function recordReplies(accountId: string, before: Obj, after: Obj) {
    const was = (before.participants ?? {}) as Record<string, Obj>;
    const now = (after.participants ?? {}) as Record<string, Obj>;
    const owner = Object.values(now).find(
      (p) => (p.roles as Record<string, boolean> | undefined)?.owner,
    );
    for (const [pid, p] of Object.entries(now)) {
      if (
        p.participationStatus !== was[pid]?.participationStatus &&
        owner &&
        typeof p.email === "string" &&
        typeof owner.email === "string"
      ) {
        sentReplies.push({
          accountId,
          uid: String(after.uid),
          from: p.email,
          to: owner.email,
          status: String(p.participationStatus),
        });
      }
    }
  }

  function invalid(a: Account, e: Record<string, unknown>): string[] {
    const bad: string[] = [];
    if (typeof e.title !== "string" || e.title === "") bad.push("title");
    if (typeof e.start !== "string") bad.push("start");
    const cals = e.calendarIds as Record<string, boolean> | undefined;
    const ids = Object.keys(cals ?? {});
    if (ids.length === 0 || ids.some((c) => !a.calendars.has(c))) {
      bad.push("calendarIds");
    }
    return bad;
  }

  function call(
    method: string,
    args: Record<string, unknown>,
    using: string[],
  ): [string, Record<string, unknown>] {
    // Minimal mail side, enough for the iMIP send: one identity per account.
    if (method === "Mailbox/get") {
      return [
        method,
        {
          list: [
            { id: "mb-drafts", role: "drafts" },
            { id: "mb-sent", role: "sent" },
          ],
        },
      ];
    }
    if (method === "Identity/get") {
      const owner = emailOf(String(args.accountId));
      return [
        method,
        { list: [{ id: `id-${args.accountId}`, name: "", email: owner }] },
      ];
    }
    if (method === "Email/set") {
      return [method, { created: { m: { id: `em${nextId++}` } } }];
    }
    if (method === "EmailSubmission/set") {
      const s = (args.create as Record<string, Record<string, unknown>>).s!;
      submissions.push({
        accountId: String(args.accountId),
        rcptTo: (s.envelope as { rcptTo: { email: string }[] }).rcptTo.map(
          (r) => r.email,
        ),
      });
      return [method, { created: { s: { id: `sub${nextId++}` } } }];
    }
    if (method === "x:Account/query" || method === "x:Account/get") {
      const all = [
        ...[...accounts.keys()]
          .filter((id) => !directoryIds.has(id))
          .map((id) => ({ id, email: emailOf(id) })),
        ...(options.directory ?? []),
      ];
      if (method === "x:Account/query") {
        const ids = all.map((d) => d.id);
        return [
          method,
          { queryState: "d1", position: 0, ids, total: ids.length },
        ];
      }
      const wanted = args.ids as string[] | null;
      const list = all
        .filter((d) => !wanted || wanted.includes(d.id))
        .map((d) => ({
          "@type": "User",
          id: d.id,
          name: d.email.split("@")[0],
          emailAddress: d.email,
        }));
      return [method, { state: "d1", list, notFound: [] }];
    }
    if (!using.includes(CALENDARS_CAPABILITY)) {
      return ["error", { type: "unknownMethod", description: method }];
    }
    const account = accounts.get(String(args.accountId));
    if (!account) return ["error", { type: "accountNotFound" }];
    const accountId = args.accountId;
    const state = `s${nextId}`;

    switch (method) {
      case "Calendar/get": {
        return [
          method,
          {
            accountId,
            state,
            list: [...account.calendars.values()],
            notFound: [],
          },
        ];
      }
      case "CalendarEvent/query": {
        const filter = (args.filter ?? {}) as Record<string, unknown>;
        let found = [...account.events.values()];
        const inCalendars = filter.inCalendars as string[] | undefined;
        if (inCalendars) {
          found = found.filter((e) =>
            inCalendars.some((c) => (e.calendarIds as object)[c as never]),
          );
        }
        if (typeof filter.uid === "string") {
          found = found.filter((e) => e.uid === filter.uid);
        }
        if (typeof filter.after === "string") {
          const after = Date.parse(filter.after);
          found = found.filter(
            (e) => startMs(e) + durationMs(e.duration) > after,
          );
        }
        if (typeof filter.before === "string") {
          const before = Date.parse(filter.before);
          found = found.filter((e) => startMs(e) < before);
        }
        found.sort((x, y) => startMs(x) - startMs(y));
        const position = Number(args.position ?? 0);
        const limit = Number(args.limit ?? 1000);
        return [
          method,
          {
            accountId,
            queryState: state,
            canCalculateChanges: false,
            position,
            ids: found.slice(position, position + limit).map((e) => e.id),
            total: args.calculateTotal ? found.length : undefined,
          },
        ];
      }
      case "CalendarEvent/get": {
        const ids = args.ids as string[];
        return [
          method,
          {
            accountId,
            state: `v${logOf(String(accountId)).seq}`,
            list: ids.flatMap((id) => account.events.get(id) ?? []),
            notFound: ids.filter((id) => !account.events.has(id)),
          },
        ];
      }
      case "CalendarEvent/changes": {
        const l = logOf(String(accountId));
        const since = /^v(\d+)$/.exec(String(args.sinceState))?.[1];
        // Like Stalwart 1.2.1 (spike HUB-0): an unknown state is invalidArguments.
        if (since === undefined) return ["error", { type: "invalidArguments" }];
        if (Number(since) < l.floor) {
          return ["error", { type: "cannotCalculateChanges" }];
        }
        const n = Number(since);
        const createdIds = [...l.born]
          .filter(([id, q]) => q > n && !l.gone.has(id))
          .map(([id]) => id);
        const updated = [...l.mod]
          .filter(
            ([id, q]) => q > n && (l.born.get(id) ?? 0) <= n && !l.gone.has(id),
          )
          .map(([id]) => id);
        const destroyed = [...l.gone]
          .filter(([, q]) => q > n)
          .map(([id]) => id);
        return [
          method,
          {
            accountId,
            oldState: String(args.sinceState),
            newState: `v${l.seq}`,
            hasMoreChanges: false,
            created: createdIds,
            updated,
            destroyed,
          },
        ];
      }
      case "CalendarEvent/set": {
        const created: Record<string, Obj> = {};
        const notCreated: Record<string, unknown> = {};
        for (const [cid, value] of Object.entries(
          (args.create ?? {}) as Record<string, Record<string, unknown>>,
        )) {
          const bad = invalid(account, value);
          if (bad.length > 0) {
            notCreated[cid] = { type: "invalidProperties", properties: bad };
            continue;
          }
          const id = `ev${nextId++}`;
          const event = {
            ...value,
            id,
            uid: typeof value.uid === "string" ? value.uid : `uid-${id}@fake`,
          } as Obj;
          account.events.set(id, event);
          touch(String(accountId), id, "new");
          created[cid] = { id, uid: event.uid };
        }
        const updated: Record<string, unknown> = {};
        const sending = args.sendSchedulingMessages === true;
        const notUpdated: Record<string, unknown> = {};
        for (const [id, changes] of Object.entries(
          (args.update ?? {}) as Record<string, Record<string, unknown>>,
        )) {
          const current = account.events.get(id);
          if (!current) {
            notUpdated[id] = { type: "notFound" };
            continue;
          }
          const next = patch(current, changes);
          const bad = invalid(account, next);
          if (bad.length > 0) {
            notUpdated[id] = { type: "invalidProperties", properties: bad };
            continue;
          }
          account.events.set(id, next);
          touch(String(accountId), id, "mod");
          updated[id] = null;
          if (sending) recordReplies(accountId as string, current, next);
        }
        const destroyed: string[] = [];
        const notDestroyed: Record<string, unknown> = {};
        for (const id of (args.destroy ?? []) as string[]) {
          if (account.events.delete(id)) {
            touch(String(accountId), id, "gone");
            destroyed.push(id);
          } else notDestroyed[id] = { type: "notFound" };
        }
        return [
          method,
          {
            accountId,
            oldState: state,
            newState: `s${nextId}`,
            created,
            notCreated,
            updated,
            notUpdated,
            destroyed,
            notDestroyed,
          },
        ];
      }
    }
    return ["error", { type: "unknownMethod", description: method }];
  }

  function putResource(
    path: string,
    textBody: string,
    headers: http.IncomingHttpHeaders,
    res: http.ServerResponse,
  ) {
    const slash = path.lastIndexOf("/") + 1;
    const files = dav.get(path.slice(0, slash));
    const name = decodeURIComponent(path.slice(slash));
    if (!files || !name.endsWith(".ics")) {
      res.writeHead(404).end();
      return;
    }
    const existing = files.get(name);
    if (headers["if-none-match"] === "*" && existing) {
      res.writeHead(412).end();
      return;
    }
    if (
      headers["if-match"] !== undefined &&
      existing?.etag !== headers["if-match"]
    ) {
      res.writeHead(412).end();
      return;
    }
    const etag = `"e${etagCounter++}"`;
    files.set(name, { text: textBody, etag });
    // Scheduling, as Stalwart does for a PUT with an ORGANIZER (spike V1, B(b)).
    const uid = icsValue(textBody, "UID") ?? "";
    const cancelled = /^STATUS:CANCELLED/im.test(textBody);
    const unfolded = textBody.replace(/\r?\n[ \t]/g, "");
    const organizer = (/^ORGANIZER[:;].*mailto:(\S+)/im.exec(unfolded) ??
      [])[1]?.toLowerCase();
    for (const m of unfolded.matchAll(/^ATTENDEE[:;].*mailto:(\S+)/gim)) {
      const email = m[1]!.toLowerCase();
      if (email === organizer) continue;
      const local = accountOfEmail.get(email);
      if (!local) {
        if (
          !externalAttendees.some((e) => e.uid === uid && e.email === email)
        ) {
          externalAttendees.push({ uid, email });
        }
        continue;
      }
      dav.get(collectionOf(local))!.set(`${uid}.ics`, { text: textBody, etag });
      davInvitations.push({
        to: email,
        uid,
        kind: cancelled ? "cancel" : "invite",
      });
    }
    res.writeHead(existing ? 204 : 201, { etag }).end();
  }

  function handleDav(
    method: string,
    url: string,
    headers: http.IncomingHttpHeaders,
    textBody: string,
    res: http.ServerResponse,
  ) {
    const path = url.split("?")[0]!;
    const refusal = refusals.findIndex((r) => r.method === method);
    if (refusal >= 0) {
      res.writeHead(refusals.splice(refusal, 1)[0]!.status).end();
      return;
    }
    if (method === "PROPFIND") {
      const children = [...dav.keys()].filter(
        (c) => c.startsWith(path) && c !== path,
      );
      if (!path.endsWith("/") || children.length === 0) {
        res.writeHead(404).end();
        return;
      }
      const nameOf = (c: string) =>
        c.endsWith("/default/") ? "Personal" : "Work";
      const responses = [
        `<d:response><d:href>${path}</d:href></d:response>`,
        ...children.map(
          (c) =>
            `<d:response><d:href>${c}</d:href><d:propstat><d:prop><d:displayname>${nameOf(c)}</d:displayname></d:prop></d:propstat></d:response>`,
        ),
      ];
      res.writeHead(207, { "content-type": "application/xml" });
      res.end(
        `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${responses.join("")}</d:multistatus>`,
      );
      return;
    }
    if (method === "PUT") return putResource(path, textBody, headers, res);
    if (method === "GET") {
      const slash = path.lastIndexOf("/") + 1;
      const found = dav
        .get(path.slice(0, slash))
        ?.get(decodeURIComponent(path.slice(slash)));
      if (!found) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        "content-type": "text/calendar; charset=utf-8",
        etag: found.etag,
      });
      res.end(found.text);
      return;
    }
    res.writeHead(405).end();
  }

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const isDav = (req.url ?? "").startsWith("/dav/");
      const body =
        text && !isDav && !(req.url ?? "").startsWith("/jmap/upload/")
          ? (JSON.parse(text) as Record<string, unknown>)
          : null;
      const given = req.headers.authorization;
      requests.push({
        method: req.method ?? "",
        url: req.url ?? "",
        hasAuthorization: given !== undefined,
        body,
      });
      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(payload));
      };
      const fault = faults.shift();
      if (fault !== undefined) return send(fault, { error: "injected" });
      if (given !== `Bearer ${key}`) {
        authFailures += 1;
        return send(401, {});
      }
      if (isDav) {
        return handleDav(
          req.method ?? "",
          req.url ?? "",
          req.headers,
          text,
          res,
        );
      }
      if (req.method === "GET" && req.url === "/jmap/session") {
        return send(200, {
          capabilities: {
            "urn:ietf:params:jmap:core": {},
            [CALENDARS_CAPABILITY]: {},
          },
          accounts: { admin: { name: "admin" } },
          primaryAccounts: {},
          apiUrl: "https://mail.cosmohpi.com/jmap/",
          state: "st1",
        });
      }
      if (
        req.method === "POST" &&
        /^\/jmap\/upload\/[^/]+\/$/.test(req.url ?? "")
      ) {
        return send(201, {
          accountId: "x",
          blobId: `up${nextId++}`,
          type: "text/calendar",
          size: 1,
        });
      }
      if (req.method === "POST" && req.url === "/jmap" && body) {
        const [method, args, id] = (
          body.methodCalls as [string, Record<string, unknown>, string][]
        )[0]!;
        const [name, answer] = call(method, args, body.using as string[]);
        return send(200, {
          sessionState: "st1",
          methodResponses: [[name, answer, id]],
        });
      }
      return send(404, {});
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    key,
    host: "127.0.0.1",
    origin: `http://127.0.0.1:${port}`,
    requests,
    /** Invitations sent after a JMAP write: always empty, as JMAP sends none. */
    sentInvitations,
    /** Mails submitted through EmailSubmission/set (the CRM's own iMIP REQUESTs). */
    submissions,
    /** iMIP REPLYs sent to organizers through `sendSchedulingMessages`. */
    sentReplies,
    /** Invitations and cancellations Stalwart sends to local attendees after a CalDAV PUT. */
    davInvitations,
    /** Attendees at no fixture account: the fixture sends them nothing. */
    externalAttendees,
    emailOf,
    /** Change an event straight in the store (seeded or not), logged for `/changes`. */
    reseed(accountId: string, id: string, event: Record<string, unknown>) {
      accounts.get(accountId)!.events.set(id, { ...event, id } as Obj);
      touch(accountId, id, "mod");
    },
    /** Remove an event straight from the store, logged for `/changes`. */
    unseed(accountId: string, id: string) {
      accounts.get(accountId)!.events.delete(id);
      touch(accountId, id, "gone");
    },
    /** Forget the change log up to now: older states answer cannotCalculateChanges. */
    truncateChanges(accountId: string) {
      const l = logOf(accountId);
      l.floor = l.seq;
    },
    /** Answer the next CalDAV request of this method with this status. */
    refuse(method: string, status: number) {
      refusals.push({ method, status });
    },
    /** CalDAV requests received. */
    davRequests: () => requests.filter((r) => r.url.startsWith("/dav/")),
    /** The .ics of an event in an account's calendar, or undefined. */
    davEvent: (
      accountId: string,
      uid: string,
      collection: "default" | "work" = "default",
    ): string | undefined =>
      dav
        .get(
          collection === "work"
            ? workCollectionOf(accountId)
            : collectionOf(accountId),
        )
        ?.get(`${uid}.ics`)?.text,
    /**
     * An attendee answers an invitation: the organizer's copy gets the new
     * PARTSTAT, as Stalwart does when the reply arrives.
     */
    reply(organizerId: string, uid: string, email: string, partstat: string) {
      const files = dav.get(collectionOf(organizerId))!;
      const found = files.get(`${uid}.ics`)!;
      const lines = found.text
        .split("\r\n")
        .map((l) =>
          l.toLowerCase().startsWith("attendee") &&
          l.toLowerCase().includes(`mailto:${email.toLowerCase()}`)
            ? l.replace(/PARTSTAT=[A-Z-]+/, `PARTSTAT=${partstat}`)
            : l,
        );
      files.set(`${uid}.ics`, {
        text: lines.join("\r\n"),
        etag: `"e${etagCounter++}"`,
      });
    },
    get authFailures() {
      return authFailures;
    },
    /** Add a calendar straight into an account's store. */
    addCalendar(accountId: string, calendar: Record<string, unknown>) {
      accounts
        .get(accountId)!
        .calendars.set(String(calendar.id), calendar as Obj);
    },
    /** Add an event straight into an account's store. */
    seed(accountId: string, event: Record<string, unknown>): string {
      const id = `ev${nextId++}`;
      accounts.get(accountId)!.events.set(id, { ...event, id } as Obj);
      touch(accountId, id, "new");
      return id;
    },
    events: (accountId: string) => [
      ...accounts.get(accountId)!.events.values(),
    ],
    /** JMAP calls received, by method name. */
    calls: (name: string) =>
      requests.filter((r) =>
        (r.body as { methodCalls?: [string][] } | null)?.methodCalls?.some(
          (c) => c[0] === name,
        ),
      ),
    /** Answer the next requests with these HTTP statuses. */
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

export type FakeCalendarServer = Awaited<
  ReturnType<typeof startFakeCalendarServer>
>;
