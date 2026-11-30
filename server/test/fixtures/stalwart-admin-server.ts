import http from "node:http";
import type { AddressInfo } from "node:net";
import {
  accountFixture,
  domainFixture,
  queuedMessageFixture,
} from "./stalwart-admin/objects.ts";
import {
  acmeFixture,
  certificateFixtures,
  dmarcExternalFixture,
  dmarcInternalFixture,
  logFixtures,
  spamClassifierFixture,
  spamSettingsFixture,
  tlsExternalFixture,
  tlsInternalFixture,
} from "./stalwart-admin/system-objects.ts";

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

/** Set a value at a JSON-pointer-like path ("credentials/0/secret"), as a JMAP patch does. */
function setPath(
  target: Record<string, unknown>,
  path: string,
  value: unknown,
) {
  // JSON-pointer escapes (RFC 6901), as in a JMAP patch path.
  const keys = path
    .split("/")
    .map((k) => k.replaceAll("~1", "/").replaceAll("~0", "~"));
  let node = target;
  for (const key of keys.slice(0, -1)) {
    const next = node[key];
    node = node[key] =
      typeof next === "object" && next !== null ? { ...next } : {};
  }
  // A null on a member of a keyed map removes it, as in a JMAP patch.
  if (
    value === null &&
    keys.length === 2 &&
    ["credentials", "aliases", "recipients", "memberGroupIds"].includes(
      keys[0]!,
    )
  ) {
    delete node[keys[1]!];
    return;
  }
  node[keys[keys.length - 1]!] = value;
}

export async function startFakeAdminServer(
  options: {
    key?: string;
    hostname?: string;
    echoKeyInErrors?: boolean;
    /**
     * Called with the plain-text password each time one is written to an
     * account (the fake stores only a hash, like Stalwart), so a test can feed
     * it to the sign-in fake.
     */
    onPassword?: (accountName: string, password: string) => void;
  } = {},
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
  // SV-System objects: settings are singletons, reports and logs are seeded.
  const seeded = (name: string, objects: Obj[]) =>
    store.set(name, new Map(objects.map((o) => [o.id, structuredClone(o)])));
  seeded("x:SpamSettings", [spamSettingsFixture]);
  seeded("x:SpamClassifier", [spamClassifierFixture as unknown as Obj]);
  seeded("x:DmarcExternalReport", [dmarcExternalFixture]);
  seeded("x:DmarcInternalReport", [dmarcInternalFixture]);
  seeded("x:TlsExternalReport", [tlsExternalFixture]);
  seeded("x:TlsInternalReport", [tlsInternalFixture]);
  seeded("x:Log", logFixtures as unknown as Obj[]);
  seeded("x:Certificate", certificateFixtures(Date.now()) as unknown as Obj[]);
  seeded("x:AcmeProvider", [acmeFixture]);
  seeded("x:SpamTrainingSample", [
    { id: "ts1", isSpam: true },
    { id: "ts2", isSpam: false },
    { id: "ts3", isSpam: true },
  ]);
  const requests: AdminRequest[] = [];
  // Plain-text passwords by account name: only to answer the sign-in endpoint below.
  const passwords = new Map<string, string>();
  let authFailures = 0;
  let nextId = 100;
  // Fault injection, consumed one request at a time.
  const faults: number[] = [];
  const destroyFaults: number[] = [];

  // App passwords and safe or blocked senders belong to one account: one
  // collection per account id.
  const PER_ACCOUNT = ["x:AppPassword", "x:SafeSender", "x:BlockedSender"];
  const collection = (name: string, accountId?: unknown) => {
    const key = PER_ACCOUNT.includes(name)
      ? `${name}@${String(accountId)}`
      : name;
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
    if (name === "x:Account") {
      const domain = collection("x:Domain").get(String(value.domainId));
      return {
        aliases: {},
        description: null,
        createdAt,
        credentials: {},
        quotas: {},
        usedDiskQuota: 0,
        emailAddress: `${String(value.name)}@${String(domain?.name ?? "unknown.test")}`,
      };
    }
    if (name === "x:MailingList") {
      const domain = collection("x:Domain").get(String(value.domainId));
      return {
        aliases: {},
        description: null,
        recipients: {},
        emailAddress: `${String(value.name)}@${String(domain?.name ?? "unknown.test")}`,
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
    if (name === "x:BlockedIp" || name === "x:AllowedIp") {
      return { createdAt, expiresAt: null, reason: null };
    }
    return {};
  }

  // Stalwart hashes a password on write: keep a hash, hand the plain text to the test hook.
  function hashSecrets(accountName: string, node: unknown): unknown {
    if (typeof node !== "object" || node === null) return node;
    return Object.fromEntries(
      Object.entries(node).map(([k, v]) => {
        if (
          (k === "secret" || k.endsWith("/secret")) &&
          typeof v === "string"
        ) {
          passwords.set(accountName, v);
          options.onPassword?.(accountName, v);
          return [k, "$argon2id$fixture$hash"];
        }
        return [k, hashSecrets(accountName, v)];
      }),
    );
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
      // Like the real server, sorting is by id only (descending on request).
      const sort = (args.sort ?? []) as {
        property: string;
        isAscending?: boolean;
      }[];
      if (sort.some((x) => x.property !== "id")) {
        return [
          "error",
          {
            type: "unsupportedSort",
            description: "Only sorting by 'id' is supported",
          },
        ];
      }
      const all = [...objects.keys()];
      if (sort[0]?.isAscending === false) all.reverse();
      const position = Number(args.position ?? 0);
      const ids = all.slice(
        position,
        args.limit === undefined ? undefined : position + Number(args.limit),
      );
      return [
        method,
        {
          accountId: "a",
          queryState: "q1",
          canCalculateChanges: false,
          position,
          ids,
          total: all.length,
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
        if (
          name === "x:Account" &&
          [...objects.values()].some(
            (o) => o.name === value.name && o.domainId === value.domainId,
          )
        ) {
          notCreated[cid] = {
            type: "alreadyExists",
            description: "Account already exists",
          };
          continue;
        }
        if (
          (name === "x:SafeSender" ||
            name === "x:BlockedSender" ||
            name === "x:AllowedIp" ||
            name === "x:BlockedIp") &&
          [...objects.values()].some((o) => o.address === value.address)
        ) {
          notCreated[cid] = {
            type: "alreadyExists",
            description: "Entry already exists",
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
        const stored =
          name === "x:Account" ? hashSecrets(String(value.name), value) : value;
        objects.set(id, {
          ...defaultsFor(name, id, value),
          ...(stored as object),
          id,
        });
        created[cid] = { id };
      }
      const updated: Record<string, null> = {};
      for (const [id, patch] of Object.entries(
        (args.update ?? {}) as Record<string, Record<string, unknown>>,
      )) {
        const found = objects.get(id);
        if (found) {
          const next: Record<string, unknown> = { ...found };
          const written =
            name === "x:Account"
              ? (hashSecrets(String(found.name), patch) as Record<
                  string,
                  unknown
                >)
              : patch;
          for (const [path, value] of Object.entries(written)) {
            setPath(next, path, value);
          }
          objects.set(id, next as Obj);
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
      // The sign-in endpoint of Stalwart (`POST /api/auth`): no key, answers 200
      // for every outcome. Only accounts whose password was set through the
      // fake can sign in (the plain text is checked here and nowhere else).
      if (req.method === "POST" && req.url === "/api/auth" && body) {
        const account = [...collection("x:Account").values()].find(
          (o) => o.emailAddress === body.accountName,
        );
        const ok =
          account !== undefined &&
          passwords.get(String(account.name)) === body.accountSecret;
        return send(200, { type: ok ? "consentRequired" : "failure" });
      }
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
    /** The objects of one type, as the fake holds them. */
    objects: (name: string) => [...collection(name).values()],
    /**
     * What a DAV, IMAP or SMTP login with an app password (or API key secret)
     * would decide: true while the account still holds that secret, either as
     * a secondary credential or as a per-account app-password row.
     */
    appPasswordAccepted(accountRef: string, secret: string): boolean {
      const inCredentials = [...collection("x:Account").values()].some(
        (o) =>
          (o.name === accountRef || o.id === accountRef) &&
          Object.values(
            (o.credentials ?? {}) as Record<string, Record<string, unknown>>,
          ).some(
            (c) =>
              (c["@type"] === "AppPassword" || c["@type"] === "ApiKey") &&
              c.secret === secret,
          ),
      );
      const inAccountRows = [
        ...collection("x:AppPassword", accountRef).values(),
      ].some((row) => row.secret === secret);
      return inCredentials || inAccountRows;
    },
    /** Add an object, as if it already existed on the server. */
    seed: (name: string, object: Obj) => {
      collection(name).set(object.id, object);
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
