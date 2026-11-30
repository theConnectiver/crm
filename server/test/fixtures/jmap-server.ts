import http from "node:http";
import type { AddressInfo } from "node:net";

// In-memory fake of the Stalwart JMAP Contacts endpoints used by the client.
// It never talks to a real server. Each mutation moves the state by one, so
// `/changes` can be answered exactly from a change log.

type Card = Record<string, unknown> & { id: string };
type LogEntry = {
  state: number;
  id: string;
  kind: "create" | "update" | "destroy";
};

export type FakeRequest = {
  method: string;
  url: string;
  authorization: string | undefined;
  body: unknown;
};

export type FakeJmapOptions = {
  token?: string;
  accountId?: string;
  maxObjectsInGet?: number;
  /** Cap on `limit` in `/query`, like a real server's `maxObjectsInQuery`. */
  maxQueryLimit?: number;
  /** Serve the session only at /jmap/session (404 on /.well-known/jmap). */
  noWellKnown?: boolean;
  /** Advertised `apiUrl` override (to test a foreign origin). */
  apiUrl?: string;
  /** Leave the contacts capability out of the session. */
  noContactsCapability?: boolean;
  /** Administration key: may call any method on the account, like the real one. */
  adminKey?: string;
  /** A second account. It sees account `g` only through address book shares. */
  peer?: { token: string; accountId: string };
  /** Called with the method name before each JMAP method runs (call order tests). */
  onMethod?: (method: string, args: Record<string, any>) => void;
};

type Principal = "owner" | "admin" | "peer";

export const FAKE_TOKEN = "svc-token-Zk3.Q9_x/7+secret=";

export async function startFakeJmapServer(options: FakeJmapOptions = {}) {
  const token = options.token ?? FAKE_TOKEN;
  const accountId = options.accountId ?? "g";
  const cards = new Map<string, Card>();
  const log: LogEntry[] = [];
  const requests: FakeRequest[] = [];
  const addressBooks: Card[] = [
    { id: "ab1", name: "Contacts", isDefault: true, sortOrder: 0 },
    { id: "ab2", name: "Clients", isDefault: false, sortOrder: 1 },
  ];
  let nextBook = 3;

  type Rights = Record<string, boolean>;
  const sharedWithPeer = (book: Card): Rights | undefined => {
    const shares = book.shareWith as Record<string, Rights> | undefined;
    return options.peer ? shares?.[options.peer.accountId] : undefined;
  };
  const visibleToPeer = (card: Card) => {
    const books = card.addressBookIds as Record<string, boolean> | undefined;
    return addressBooks.some(
      (b) => books?.[b.id] && sharedWithPeer(b)?.mayRead === true,
    );
  };
  let state = 0;
  let nextId = 1;
  let origin = "";
  // Fault injection, consumed one request at a time.
  const faults: { status: number; headers?: Record<string, string> }[] = [];
  let delayMs = 0;
  let dropGet = 0;
  // Cards that may still be created before creates fail; null means no limit.
  let createsLeft: number | null = null;

  const stateName = (n: number) => `s${n}`;
  const bump = (id: string, kind: LogEntry["kind"]) => {
    state += 1;
    log.push({ state, id, kind });
  };

  function patchCard(card: Card, patch: Record<string, unknown>): Card {
    const next: Record<string, unknown> = structuredClone(card);
    for (const [path, value] of Object.entries(patch)) {
      const keys = path.split("/");
      let node = next as Record<string, unknown>;
      for (const key of keys.slice(0, -1)) {
        node[key] = typeof node[key] === "object" && node[key] ? node[key] : {};
        node = node[key] as Record<string, unknown>;
      }
      const last = keys[keys.length - 1] as string;
      if (value === null) delete node[last];
      else node[last] = value;
    }
    return next as Card;
  }

  function matches(card: Card, filter: Record<string, unknown> | undefined) {
    if (!filter) return true;
    if (typeof filter.inAddressBook === "string") {
      const books = card.addressBookIds as Record<string, boolean> | undefined;
      if (!books?.[filter.inAddressBook]) return false;
    }
    if (typeof filter.text === "string") {
      if (
        !JSON.stringify(card).toLowerCase().includes(filter.text.toLowerCase())
      ) {
        return false;
      }
    }
    return true;
  }

  function handle(
    method: string,
    a: Record<string, any>,
    who: Principal,
  ): [string, unknown] {
    if (a.accountId !== accountId)
      return ["error", { type: "accountNotFound" }];
    options.onMethod?.(method, a);
    if (who === "peer" && !/\/(get|query)$/.test(method)) {
      return ["error", { type: "forbidden" }];
    }
    switch (method) {
      case "ContactCard/query": {
        const all = [...cards.values()]
          .filter((c) => who !== "peer" || visibleToPeer(c))
          .filter((c) => matches(c, a.filter));
        const position = a.position ?? 0;
        const limit = Math.min(a.limit ?? 1000, options.maxQueryLimit ?? 1000);
        return [
          method,
          {
            accountId,
            queryState: stateName(state),
            canCalculateChanges: true,
            position,
            ids: all.slice(position, position + limit).map((c) => c.id),
            total: a.calculateTotal ? all.length : undefined,
            limit: options.maxQueryLimit,
          },
        ];
      }
      case "ContactCard/get": {
        const ids: string[] = a.ids ?? [...cards.keys()];
        if (ids.length > (options.maxObjectsInGet ?? 500)) {
          return ["error", { type: "requestTooLarge" }];
        }
        const list = ids.flatMap((id) => {
          const c = cards.get(id);
          return c && (who !== "peer" || visibleToPeer(c)) ? [c] : [];
        });
        // Fault: silently leave cards out, without reporting them in notFound.
        if (dropGet > 0 && list.length > 0) list.splice(0, dropGet);
        return [
          method,
          {
            accountId,
            state: stateName(state),
            list,
            notFound: ids.filter((id) => {
              const c = cards.get(id);
              return !c || (who === "peer" && !visibleToPeer(c));
            }),
          },
        ];
      }
      case "ContactCard/set": {
        if (a.ifInState !== undefined && a.ifInState !== stateName(state)) {
          return ["error", { type: "stateMismatch" }];
        }
        const oldState = stateName(state);
        const out: Record<string, any> = {
          accountId,
          oldState,
          created: {},
          updated: {},
          destroyed: [],
          notCreated: {},
          notUpdated: {},
          notDestroyed: {},
        };
        for (const [cid, obj] of Object.entries<Record<string, any>>(
          a.create ?? {},
        )) {
          if (
            typeof obj["@type"] !== "string" ||
            obj.addressBookIds === undefined
          ) {
            out.notCreated[cid] = {
              type: "invalidProperties",
              properties: ["addressBookIds"],
              description: "addressBookIds is required",
            };
            continue;
          }
          if (createsLeft !== null) {
            if (createsLeft === 0) {
              out.notCreated[cid] = { type: "serverFail" };
              continue;
            }
            createsLeft -= 1;
          }
          const id = `c${nextId++}`;
          const uid = typeof obj.uid === "string" ? obj.uid : `uid-${id}`;
          cards.set(id, { ...obj, id, uid });
          bump(id, "create");
          out.created[cid] = { id, uid };
        }
        for (const [id, patch] of Object.entries<Record<string, unknown>>(
          a.update ?? {},
        )) {
          const card = cards.get(id);
          if (!card) {
            out.notUpdated[id] = { type: "notFound" };
          } else if ("uid" in patch) {
            out.notUpdated[id] = {
              type: "invalidProperties",
              properties: ["uid"],
            };
          } else {
            cards.set(id, patchCard(card, patch));
            bump(id, "update");
            out.updated[id] = null;
          }
        }
        for (const id of (a.destroy ?? []) as string[]) {
          if (!cards.has(id)) {
            out.notDestroyed[id] = { type: "notFound" };
          } else {
            cards.delete(id);
            bump(id, "destroy");
            out.destroyed.push(id);
          }
        }
        out.newState = stateName(state);
        return [method, out];
      }
      case "ContactCard/changes": {
        const since = /^s(\d+)$/.exec(String(a.sinceState));
        if (
          !since ||
          Number(since[1]) > state ||
          Number(since[1]) < oldestState
        ) {
          return ["error", { type: "cannotCalculateChanges" }];
        }
        const from = Number(since[1]);
        const pending = log.filter((e) => e.state > from);
        const window = pending.slice(0, a.maxChanges ?? pending.length);
        const created = new Set<string>();
        const updated = new Set<string>();
        const destroyed = new Set<string>();
        for (const e of window) {
          if (e.kind === "create") created.add(e.id);
          else if (e.kind === "update") {
            if (!created.has(e.id)) updated.add(e.id);
          } else if (created.delete(e.id)) {
            // created and destroyed inside the window: nothing to report
          } else {
            updated.delete(e.id);
            destroyed.add(e.id);
          }
        }
        const last = window[window.length - 1];
        return [
          method,
          {
            accountId,
            oldState: stateName(from),
            newState: stateName(last ? last.state : from),
            hasMoreChanges: window.length < pending.length,
            created: [...created],
            updated: [...updated],
            destroyed: [...destroyed],
          },
        ];
      }
      case "AddressBook/get": {
        const ids: string[] | null = a.ids;
        const visible = addressBooks
          .filter((b) => who !== "peer" || sharedWithPeer(b)?.mayRead === true)
          .map((b) =>
            who === "peer" ? { ...b, myRights: sharedWithPeer(b) } : b,
          );
        const list = ids ? visible.filter((b) => ids.includes(b.id)) : visible;
        return [
          method,
          {
            accountId,
            state: "ab-s0",
            list,
            notFound: (ids ?? []).filter(
              (id) => !list.some((b) => b.id === id),
            ),
          },
        ];
      }
      case "AddressBook/set": {
        const out: Record<string, any> = {
          accountId,
          oldState: "ab-s0",
          newState: "ab-s0",
          created: {},
          updated: {},
          destroyed: [],
          notCreated: {},
          notUpdated: {},
          notDestroyed: {},
        };
        for (const [cid, obj] of Object.entries<Record<string, any>>(
          a.create ?? {},
        )) {
          if (typeof obj.name !== "string") {
            out.notCreated[cid] = {
              type: "invalidProperties",
              properties: ["name"],
            };
            continue;
          }
          const id = `ab${nextBook++}`;
          addressBooks.push({ isDefault: false, sortOrder: 0, ...obj, id });
          out.created[cid] = { id };
        }
        for (const [id, patch] of Object.entries<Record<string, unknown>>(
          a.update ?? {},
        )) {
          const i = addressBooks.findIndex((b) => b.id === id);
          if (i < 0) out.notUpdated[id] = { type: "notFound" };
          else {
            addressBooks[i] = { ...addressBooks[i]!, ...patch } as Card;
            out.updated[id] = null;
          }
        }
        return [method, out];
      }
      default:
        return ["error", { type: "unknownMethod" }];
    }
  }

  // Changes older than this state can no longer be computed.
  let oldestState = 0;

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      requests.push({
        method: req.method ?? "",
        url: req.url ?? "",
        authorization: req.headers.authorization,
        body: raw ? JSON.parse(raw) : undefined,
      });
      const reply = () => {
        const fault = faults.shift();
        if (fault) {
          res.writeHead(fault.status, fault.headers);
          res.end("fault");
          return;
        }
        const bearer = req.headers.authorization;
        const who: Principal | undefined =
          bearer === `Bearer ${token}`
            ? "owner"
            : options.adminKey && bearer === `Bearer ${options.adminKey}`
              ? "admin"
              : options.peer && bearer === `Bearer ${options.peer.token}`
                ? "peer"
                : undefined;
        if (!who) {
          res.writeHead(401, { "content-type": "application/problem+json" });
          res.end(JSON.stringify({ type: "about:blank", status: 401 }));
          return;
        }
        const json = (body: unknown) => {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify(body));
        };
        if (req.url === "/.well-known/jmap" && req.method === "GET") {
          if (options.noWellKnown) {
            res.writeHead(404).end();
          } else {
            res.writeHead(307, { location: `${origin}/jmap/session` }).end();
          }
          return;
        }
        if (req.url === "/jmap/session" && req.method === "GET") {
          const capabilities: Record<string, unknown> = {
            "urn:ietf:params:jmap:core": {
              maxObjectsInGet: options.maxObjectsInGet ?? 500,
              maxCallsInRequest: 16,
            },
          };
          if (!options.noContactsCapability) {
            capabilities["urn:ietf:params:jmap:contacts"] = {};
          }
          json({
            capabilities,
            accounts: { [accountId]: { name: "g", isPersonal: true } },
            primaryAccounts: { "urn:ietf:params:jmap:contacts": accountId },
            username: "admin@cosmohpi.com",
            apiUrl: options.apiUrl ?? `${origin}/jmap/api`,
            state: "sess-1",
          });
          return;
        }
        // `/jmap` is the path the administration client uses.
        if (
          (req.url === "/jmap/api" || req.url === "/jmap") &&
          req.method === "POST"
        ) {
          const body = JSON.parse(raw) as {
            methodCalls: [string, any, string][];
          };
          json({
            methodResponses: body.methodCalls.map(([m, args, id]) => {
              const [name, result] = handle(m, args, who);
              return [name, result, id];
            }),
            sessionState: "sess-1",
          });
          return;
        }
        res.writeHead(404).end();
      };
      if (delayMs > 0) setTimeout(reply, delayMs);
      else reply();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    origin,
    host: "127.0.0.1",
    token,
    requests,
    /** Requests that reached the JMAP API (not the session). */
    apiCalls: (name?: string) =>
      requests.filter((r) => {
        if (r.url !== "/jmap/api" && r.url !== "/jmap") return false;
        const calls = (r.body as { methodCalls: [string][] }).methodCalls;
        return name === undefined || calls.some((c) => c[0] === name);
      }),
    /** Add a card straight into the store (counts as a create). */
    seed(card: Record<string, unknown>, addressBookId = "ab1"): string {
      const id = `c${nextId++}`;
      cards.set(id, { addressBookIds: { [addressBookId]: true }, ...card, id });
      bump(id, "create");
      return id;
    },
    get state() {
      return stateName(state);
    },
    card: (id: string) => cards.get(id),
    count: () => cards.size,
    /** Forget the change log up to now: older states answer cannotCalculateChanges. */
    expireChanges() {
      oldestState = state;
    },
    /** The next requests answer these statuses, in order, before normal service. */
    failNext(
      ...statuses: { status: number; headers?: Record<string, string> }[]
    ) {
      faults.push(...statuses);
    },
    /** The next card reads silently omit this many cards (a partial read). */
    setDropGet(n: number) {
      dropGet = n;
    },
    /** Only `n` more cards can be created; the others fail (null lifts the limit). */
    limitCreates(n: number | null) {
      createsLeft = n;
    },
    setDelay(ms: number) {
      delayMs = ms;
    },
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}

export type FakeJmapServer = Awaited<ReturnType<typeof startFakeJmapServer>>;
