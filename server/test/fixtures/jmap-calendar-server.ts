import http from "node:http";
import type { AddressInfo } from "node:net";

// In-memory fake of the Stalwart 1.2.1 JMAP Calendars endpoints as the CRM
// reaches them: the administration key as Bearer, the target `accountId` in
// every call (spike V1, B(a)). Several accounts live side by side. It never
// talks to a real server.
//
// Like the real server (spike V1, B(b)), `CalendarEvent/set` stores the event
// and sends nothing: `sentInvitations` stays empty so a test can say so.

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

export async function startFakeCalendarServer(
  options: { key?: string; accounts?: string[] } = {},
) {
  const key = options.key ?? FAKE_CALENDAR_KEY;
  const accounts = new Map<string, Account>();
  for (const id of options.accounts ?? ["acc-a", "acc-b"]) {
    accounts.set(id, {
      calendars: new Map([
        [
          `${id}-cal`,
          { id: `${id}-cal`, name: "Personal", isDefault: true } as Obj,
        ],
        [`${id}-work`, { id: `${id}-work`, name: "Work" } as Obj],
      ]),
      events: new Map(),
    });
  }
  const requests: CalendarRequest[] = [];
  const sentInvitations: unknown[] = [];
  let authFailures = 0;
  let nextId = 1;
  const faults: number[] = [];

  function patch(event: Obj, changes: Record<string, unknown>): Obj {
    const next = structuredClone(event) as Record<string, unknown>;
    for (const [path, value] of Object.entries(changes)) {
      if (value === null) delete next[path];
      else next[path] = value;
    }
    return next as Obj;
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
            state,
            list: ids.flatMap((id) => account.events.get(id) ?? []),
            notFound: ids.filter((id) => !account.events.has(id)),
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
          const event = { ...value, id, uid: `uid-${id}@fake` } as Obj;
          account.events.set(id, event);
          created[cid] = { id, uid: event.uid };
        }
        const updated: Record<string, unknown> = {};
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
          updated[id] = null;
        }
        const destroyed: string[] = [];
        const notDestroyed: Record<string, unknown> = {};
        for (const id of (args.destroy ?? []) as string[]) {
          if (account.events.delete(id)) destroyed.push(id);
          else notDestroyed[id] = { type: "notFound" };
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

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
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
    /** Invitations the server sent: always empty, as JMAP sends none. */
    sentInvitations,
    get authFailures() {
      return authFailures;
    },
    /** Add an event straight into an account's store. */
    seed(accountId: string, event: Record<string, unknown>): string {
      const id = `ev${nextId++}`;
      accounts.get(accountId)!.events.set(id, { ...event, id } as Obj);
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
