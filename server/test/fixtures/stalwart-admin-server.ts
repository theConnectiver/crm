import http from "node:http";
import type { AddressInfo } from "node:net";
import {
  accountFixture,
  domainFixture,
  queuedMessageFixture,
} from "./stalwart-admin/objects.ts";

// In-memory fake of the Stalwart 1.2.1 administration API as the CRM uses it:
// `GET /jmap/session` and `POST /jmap` with `x:<Object>/get|query|set`.
// Authentication is a Bearer key. It never talks to a real server.

type Obj = Record<string, unknown> & { id: string };

export type AdminRequest = {
  method: string;
  url: string;
  hasAuthorization: boolean;
  body: unknown;
};

/** What the fake "generates": about 392 characters for RSA, 44 for Ed25519, like the real ones. */
export function fixturePublicKey(
  type: string,
  selector: string,
  domainId: string,
  id: string,
): string {
  const seed = Buffer.from(`fixture:${selector}:${domainId}:${id}:`).toString(
    "base64",
  );
  const length = type === "Dkim1Ed25519Sha256" ? 44 : 392;
  return seed.repeat(Math.ceil(length / seed.length)).slice(0, length);
}

export const FAKE_ADMIN_KEY = "adm-key-Qx7.v2_Lm9+secretvalue/Zz=";

export async function startFakeAdminServer(
  options: { key?: string; hostname?: string; echoKeyInErrors?: boolean } = {},
) {
  const key = options.key ?? FAKE_ADMIN_KEY;
  const store = new Map<string, Map<string, Obj>>([
    ["x:Domain", new Map([[domainFixture.id, structuredClone(domainFixture)]])],
    ["x:DkimSignature", new Map()],
    [
      "x:Account",
      new Map([[accountFixture.id, structuredClone(accountFixture)]]),
    ],
    [
      "x:QueuedMessage",
      new Map([
        [queuedMessageFixture.id, structuredClone(queuedMessageFixture)],
      ]),
    ],
  ]);
  const requests: AdminRequest[] = [];
  let authFailures = 0;
  let nextId = 100;
  // Fault injection, consumed one request at a time.
  const faults: number[] = [];
  const destroyFaults: number[] = [];

  // App passwords belong to one account: one collection per account id.
  const collection = (name: string, accountId?: unknown) => {
    const key =
      name === "x:AppPassword" ? `${name}@${String(accountId)}` : name;
    let c = store.get(key);
    if (!c) store.set(key, (c = new Map()));
    return c;
  };
  let secrets = 0;

  // What the server fills in on a create, as far as the CRM reads it. A DKIM
  // key pair is "generated": the public key is derived from the selector.
  function defaultsFor(
    name: string,
    id: string,
    value: Record<string, unknown>,
  ) {
    const createdAt = "2026-11-30T08:00:00Z";
    if (name === "x:Domain") {
      return {
        aliases: {},
        description: null,
        enable: true,
        createdAt,
        dnsZoneFile: "",
      };
    }
    if (name === "x:DkimSignature") {
      return {
        createdAt,
        stage: "active",
        publicKey: fixturePublicKey(
          String(value["@type"]),
          String(value.selector),
          String(value.domainId),
          id,
        ),
        privateKey: {
          "@type": "Text",
          secret: "-----BEGIN FIXTURE PRIVATE KEY-----",
        },
      };
    }
    return {};
  }

  function call(method: string, args: Record<string, unknown>) {
    const [name, op] = method.split("/") as [string, string];
    const objects = collection(name, args.accountId);
    if (op === "get") {
      const ids = args.ids as string[] | null;
      const wanted = ids ?? [...objects.keys()];
      const props = args.properties as string[] | undefined;
      const list: Obj[] = [];
      const notFound: string[] = [];
      for (const id of wanted) {
        const found = objects.get(id);
        if (!found) notFound.push(id);
        else if (props) {
          list.push(
            Object.fromEntries(
              Object.entries(found).filter(
                ([k]) => k === "id" || props.includes(k),
              ),
            ) as Obj,
          );
        } else list.push(found);
      }
      return [method, { accountId: "a", state: "s1", list, notFound }];
    }
    if (op === "query") {
      const ids = [...objects.keys()];
      return [
        method,
        {
          accountId: "a",
          queryState: "q1",
          canCalculateChanges: false,
          position: 0,
          ids,
          total: ids.length,
        },
      ];
    }
    if (op === "set") {
      const created: Record<string, Obj> = {};
      const notCreated: Record<string, unknown> = {};
      for (const [cid, value] of Object.entries(
        (args.create ?? {}) as Record<string, Record<string, unknown>>,
      )) {
        if (value.name === "invalid") {
          notCreated[cid] = {
            type: "invalidProperties",
            properties: ["name"],
            description: "Invalid name",
          };
          continue;
        }
        if (
          name === "x:Domain" &&
          [...objects.values()].some((o) => o.name === value.name)
        ) {
          notCreated[cid] = {
            type: "alreadyExists",
            description: "Domain already exists",
          };
          continue;
        }
        const id = `n${nextId++}`;
        if (name === "x:AppPassword") {
          // The server makes the secret and shows it in this answer only.
          const secret = `app-secret-${(secrets += 1)}-Zk3pQ9vLm2`;
          const createdAt = "2026-11-30T10:00:00Z";
          objects.set(id, { ...value, id, secret, createdAt, expiresAt: null });
          created[cid] = { id, secret, createdAt };
          continue;
        }
        objects.set(id, { ...defaultsFor(name, id, value), ...value, id });
        created[cid] = { id };
      }
      const updated: Record<string, null> = {};
      for (const [id, patch] of Object.entries(
        (args.update ?? {}) as Record<string, Record<string, unknown>>,
      )) {
        const found = objects.get(id);
        if (found) {
          objects.set(id, { ...found, ...patch });
          updated[id] = null;
        }
      }
      const destroyed: string[] = [];
      const notDestroyed: Record<string, unknown> = {};
      for (const id of (args.destroy ?? []) as string[]) {
        if (objects.delete(id)) destroyed.push(id);
        else notDestroyed[id] = { type: "notFound" };
      }
      return [
        method,
        {
          accountId: "a",
          oldState: "s1",
          newState: "s2",
          created,
          updated,
          notCreated,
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
      const destroying =
        body !== null && JSON.stringify(body).includes('"destroy"');
      const fault =
        (destroying ? destroyFaults.shift() : undefined) ?? faults.shift();
      if (fault !== undefined) return send(fault, { error: "injected" });
      if (given !== `Bearer ${key}`) {
        authFailures += 1;
        // A badly behaved server that echoes the credential it was given.
        return send(
          401,
          options.echoKeyInErrors ? { detail: `bad credentials ${given}` } : {},
        );
      }
      if (req.method === "GET" && req.url === "/jmap/session") {
        return send(200, {
          capabilities: { "urn:ietf:params:jmap:core": {} },
          accounts: { a: { name: "admin" } },
          primaryAccounts: {},
          // The public address: the client must not follow it.
          apiUrl: "https://mail.cosmohpi.com/jmap/",
          state: "st1",
        });
      }
      if (req.method === "POST" && req.url === "/jmap" && body) {
        const calls = body.methodCalls as [
          string,
          Record<string, unknown>,
          string,
        ][];
        const [method, args, id] = calls[0]!;
        const [name, answer] = call(method, args) as [string, unknown];
        return send(200, {
          sessionState: "st1",
          methodResponses: [[name, answer, id]],
        });
      }
      return send(404, {});
    });
  });

  await new Promise<void>((resolve) =>
    server.listen(0, options.hostname ?? "127.0.0.1", resolve),
  );
  const { port } = server.address() as AddressInfo;
  const host = options.hostname ?? "127.0.0.1";

  return {
    key,
    host,
    origin: `http://${host}:${port}`,
    requests,
    get authFailures() {
      return authFailures;
    },
    /**
     * What a DAV, IMAP or SMTP login with an app password would decide:
     * true while the account still holds that secret, false once revoked.
     */
    appPasswordAccepted(accountId: string, secret: string) {
      return [...collection("x:AppPassword", accountId).values()].some(
        (row) => row.secret === secret,
      );
    },
    /** Answer the next requests with these HTTP statuses. */
    fail(...statuses: number[]) {
      faults.push(...statuses);
    },
    /** Answer the next destroy calls with these HTTP statuses. */
    failDestroy(...statuses: number[]) {
      destroyFaults.push(...statuses);
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export type FakeAdminServer = Awaited<ReturnType<typeof startFakeAdminServer>>;
