// Spike V1: internal credential check and server-side access to Stalwart.
//
//   STALWART_INTERNAL_URL=http://stalwart:8080 STALWART_ADMIN_KEY=... \
//     node scripts/spike-v1.ts
//
// Reads its configuration from the environment only (STALWART_INTERNAL_URL,
// STALWART_ADMIN_KEY; optional SPIKE_DAV_HOST, default crm.cosmohpi.com, the
// public host used for the DAV checks). Prints no credential: every secret
// it creates or reads is registered and masked in all output. It creates
// disposable accounts named "spike-v1-*" and deletes them in `finally`.
// Never point it at real accounts: it only touches accounts it created.
//
// The output is one line per check: RESULT|<id>|<proven|not proven>|<request>|<observed>

import { createHmac, randomBytes } from "node:crypto";
import { Socket } from "node:net";

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} is required`);
    process.exit(2);
  }
  return value;
};

const BASE = required("STALWART_INTERNAL_URL").replace(/\/+$/, "");
const ADMIN_KEY = required("STALWART_ADMIN_KEY");
const DAV_HOST = process.env.SPIKE_DAV_HOST ?? "crm.cosmohpi.com";
const DOMAIN = "mail.theconnective.fr";
const PREFIX = "spike-v1-";
const DESCRIPTION = "spike V1 disposable";

// ---------- masking ----------
const secrets = new Set<string>([ADMIN_KEY]);
const mask = (text: string): string => {
  let out = text;
  for (const secret of secrets) {
    if (secret.length < 4) continue;
    out = out.split(secret).join("***");
    out = out.split(Buffer.from(secret).toString("base64")).join("***");
  }
  return out;
};
const say = (line: string) => process.stdout.write(`${mask(line)}\n`);
const short = (value: unknown, max = 400): string => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const flat = (text ?? "").replace(/\s+/g, " ");
  return flat.length > max ? `${flat.slice(0, max)}...` : flat;
};

const results: string[] = [];
const record = (
  id: string,
  verdict: "proven" | "not proven",
  request: string,
  observed: unknown,
) => {
  const line = `RESULT|${id}|${verdict}|${request}|${short(observed, 700)}`;
  results.push(line);
  say(line);
};

// ---------- TOTP (RFC 6238, SHA-1, 6 digits, 30 s) ----------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const base32 = (buf: Buffer): string => {
  let bits = "";
  for (const byte of buf) bits += byte.toString(2).padStart(8, "0");
  let out = "";
  for (let i = 0; i + 5 <= bits.length; i += 5)
    out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
};
const unbase32 = (text: string): Buffer => {
  let bits = "";
  for (const ch of text) bits += B32.indexOf(ch).toString(2).padStart(5, "0");
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8)
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
};
const totp = (secretB32: string, offsetSteps = 0): string => {
  const counter = Math.floor(Date.now() / 30_000) + offsetSteps;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", unbase32(secretB32)).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
};

// ---------- HTTP ----------
type Reply = {
  status: number;
  headers: Record<string, string>;
  text: string;
  error?: string;
};

const http = async (
  method: string,
  url: string,
  opts: { headers?: Record<string, string>; body?: string } = {},
): Promise<Reply> => {
  try {
    const response = await fetch(url, {
      method,
      headers: opts.headers,
      body: opts.body,
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
    const headers: Record<string, string> = {};
    for (const name of [
      "location",
      "content-type",
      "www-authenticate",
      "dav",
      "server",
    ]) {
      const value = response.headers.get(name);
      if (value) headers[name] = value;
    }
    return { status: response.status, headers, text: await response.text() };
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause;
    return {
      status: 0,
      headers: {},
      text: "",
      error: `${(error as Error).message}${cause?.code ? ` (${cause.code})` : ""}`,
    };
  }
};

const basic = (user: string, pass: string) =>
  `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
const bearer = (token: string) => `Bearer ${token}`;

type Auth = { label: string; header: string };
const adminAuth: Auth = { label: "admin key", header: bearer(ADMIN_KEY) };

const USING = [
  "urn:ietf:params:jmap:core",
  "urn:stalwart:jmap",
  "urn:ietf:params:jmap:mail",
  "urn:ietf:params:jmap:submission",
  "urn:ietf:params:jmap:contacts",
  "urn:ietf:params:jmap:calendars",
  "urn:ietf:params:jmap:principals",
];

type Call = [string, Record<string, unknown>, string];
type JmapReply = {
  status: number;
  responses: Call[];
  raw: Reply;
};

const jmap = async (
  auth: Auth,
  calls: Call[],
  using = USING,
): Promise<JmapReply> => {
  const raw = await http("POST", `${BASE}/jmap`, {
    headers: { authorization: auth.header, "content-type": "application/json" },
    body: JSON.stringify({ using, methodCalls: calls }),
  });
  let responses: Call[] = [];
  try {
    responses =
      (JSON.parse(raw.text) as { methodResponses?: Call[] }).methodResponses ??
      [];
  } catch {
    /* not JSON: the caller reads raw */
  }
  return { status: raw.status, responses, raw };
};

const first = (reply: JmapReply, name?: string): Record<string, unknown> => {
  const found =
    reply.responses.find((r) => !name || r[2] === name) ?? reply.responses[0];
  return found ? found[1] : {};
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- disposable accounts ----------
type Account = {
  id: string;
  email: string;
  password: string;
  totpSecret?: string;
};
const created: string[] = [];
const randomWord = (n: number) => randomBytes(n).toString("hex");

const adminSet = async (calls: Call[]) =>
  jmap(adminAuth, calls, [USING[0], USING[1]]);

const createAccount = async (
  domainId: string,
  label: string,
  withTotp: boolean,
): Promise<Account> => {
  const name = `${PREFIX}${label}-${randomWord(3)}`;
  const password = `Sp${randomWord(12)}!`;
  secrets.add(password);
  const account: Account = { id: "", email: `${name}@${DOMAIN}`, password };
  const credentials: Record<string, unknown> = {
    "0": { "@type": "Password", secret: password },
  };
  if (withTotp) {
    account.totpSecret = base32(randomBytes(20));
    secrets.add(account.totpSecret);
    (credentials["0"] as Record<string, unknown>).otpUrl =
      `otpauth://totp/spike:${name}?secret=${account.totpSecret}&issuer=spike&algorithm=SHA1&digits=6&period=30`;
  }
  const reply = await adminSet([
    [
      "x:Account/set",
      {
        create: {
          a: {
            "@type": "User",
            name,
            domainId,
            description: DESCRIPTION,
            credentials,
          },
        },
      },
      "c",
    ],
  ]);
  const made = (
    first(reply).created as Record<string, { id: string }> | undefined
  )?.a;
  if (!made)
    throw new Error(`account creation failed: ${short(reply.raw.text, 300)}`);
  account.id = made.id;
  created.push(made.id);
  return account;
};

const createAppPassword = async (account: Account): Promise<string> => {
  const reply = await adminSet([
    [
      "x:AppPassword/set",
      {
        accountId: account.id,
        create: { p: { description: "spike V1 dav", allowedIps: {} } },
      },
      "p",
    ],
  ]);
  const made = (
    first(reply).created as Record<string, { secret: string }> | undefined
  )?.p;
  if (!made)
    throw new Error(
      `app password creation failed: ${short(reply.raw.text, 300)}`,
    );
  secrets.add(made.secret);
  return made.secret;
};

// ---------- section A: login ----------
const sessionCheck = async (user: string, pass: string) => {
  const reply = await http("GET", `${BASE}/jmap/session`, {
    headers: { authorization: basic(user, pass) },
  });
  let username = "";
  try {
    username = (JSON.parse(reply.text) as { username?: string }).username ?? "";
  } catch {
    /* not JSON */
  }
  return { status: reply.status, username, error: reply.error };
};

const sectionA = async (plain: Account, otp: Account, otpApp: string) => {
  const show = (r: { status: number; username: string; error?: string }) =>
    `HTTP ${r.status}${r.username ? ` username=${r.username}` : ""}${r.error ? ` ${r.error}` : ""}`;

  const okPlain = await sessionCheck(plain.email, plain.password);
  record(
    "A1",
    okPlain.status === 200 && okPlain.username === plain.email
      ? "proven"
      : "not proven",
    "GET /jmap/session, Basic email:password (password-only account)",
    show(okPlain),
  );
  const badPlain = await sessionCheck(plain.email, `${plain.password}x`);
  record(
    "A2",
    badPlain.status === 401 ? "proven" : "not proven",
    "GET /jmap/session, Basic email:wrong password",
    show(badPlain),
  );
  const unknown = await sessionCheck(
    `${PREFIX}nobody-${randomWord(3)}@${DOMAIN}`,
    "whatever-12345",
  );
  record(
    "A3",
    unknown.status === 401 ? "proven" : "not proven",
    "GET /jmap/session, Basic unknown-email:password",
    show(unknown),
  );

  const noCode = await sessionCheck(otp.email, otp.password);
  record(
    "A4",
    noCode.status === 401 ? "proven" : "not proven",
    "GET /jmap/session, Basic email:password on a TOTP account (no code)",
    `${show(noCode)} (401 = TOTP enforced; 200 = TOTP silently ignored)`,
  );

  const code = totp(otp.totpSecret as string);
  const forms: Array<[string, string]> = [
    ["password$code", `${otp.password}$${code}`],
    ["password:code", `${otp.password}:${code}`],
    ["passwordcode", `${otp.password}${code}`],
    ["password+code", `${otp.password}+${code}`],
  ];
  let working = "";
  for (const [label, pass] of forms) {
    secrets.add(pass);
    const r = await sessionCheck(otp.email, pass);
    record(
      `A5-${label}`,
      r.status === 200 && r.username === otp.email ? "proven" : "not proven",
      `GET /jmap/session, Basic email:${label} (correct current TOTP code)`,
      show(r),
    );
    if (r.status === 200 && !working) working = label;
  }
  if (working) {
    const wrongCode = totp(otp.totpSecret as string, 5);
    const sep =
      working === "password$code"
        ? "$"
        : working === "password:code"
          ? ":"
          : working === "password+code"
            ? "+"
            : "";
    const wrongPass = `${otp.password}${sep}${wrongCode}`;
    secrets.add(wrongPass);
    const r = await sessionCheck(otp.email, wrongPass);
    record(
      "A6",
      r.status === 401 ? "proven" : "not proven",
      `GET /jmap/session, Basic email:${working} with a wrong TOTP code`,
      show(r),
    );
  }

  const appPw = await sessionCheck(otp.email, otpApp);
  record(
    "A7",
    appPw.status === 200 ? "proven" : "not proven",
    "GET /jmap/session, Basic email:app password on the TOTP account (risk probe: an app password must not pass as a login password)",
    `${show(appPw)} (200 = app password bypasses TOTP; the CRM must reject it another way)`,
  );

  // Internal authentication endpoints.
  const meta = await http(
    "GET",
    `${BASE}/.well-known/oauth-authorization-server`,
  );
  let endpoints = "";
  try {
    const doc = JSON.parse(meta.text) as Record<string, unknown>;
    endpoints = short({
      token: doc.token_endpoint,
      device: doc.device_authorization_endpoint,
      grants: doc.grant_types_supported,
    });
  } catch {
    endpoints = `HTTP ${meta.status}`;
  }
  record(
    "A8",
    "proven",
    "GET /.well-known/oauth-authorization-server (discovery, informational)",
    endpoints,
  );

  const form = (params: Record<string, string>) =>
    new URLSearchParams(params).toString();
  const tokenUrl = `${BASE}/auth/token`;
  const ropc = await http("POST", tokenUrl, {
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form({
      grant_type: "password",
      username: plain.email,
      password: plain.password,
    }),
  });
  record(
    "A9",
    ropc.status === 200 ? "proven" : "not proven",
    "POST /auth/token grant_type=password (resource owner password) on the password-only account",
    `HTTP ${ropc.status} ${ropc.status === 200 ? "(token issued)" : short(ropc.text, 200)}${ropc.error ?? ""}`,
  );
  const ropcOtp = await http("POST", tokenUrl, {
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form({
      grant_type: "password",
      username: otp.email,
      password: `${otp.password}$${totp(otp.totpSecret as string)}`,
    }),
  });
  record(
    "A10",
    ropcOtp.status === 200 ? "proven" : "not proven",
    "POST /auth/token grant_type=password with password$code on the TOTP account",
    `HTTP ${ropcOtp.status} ${ropcOtp.status === 200 ? "(token issued)" : short(ropcOtp.text, 200)}${ropcOtp.error ?? ""}`,
  );

  // IMAP LOGIN on the internal address (non-HTTP third path).
  const host = new URL(BASE).hostname;
  const imap = (user: string, pass: string) =>
    new Promise<string>((resolve) => {
      const socket = new Socket();
      let data = "";
      socket.setTimeout(8000, () => {
        socket.destroy();
        resolve(`timeout ${short(data, 120)}`);
      });
      socket.on("error", (e) => resolve(`error ${e.message}`));
      socket.on("data", (chunk) => {
        data += chunk.toString();
        if (/^a1 (OK|NO|BAD)/m.test(data)) {
          socket.destroy();
          resolve(/^a1 (OK|NO|BAD)/m.exec(data)?.[0] ?? "");
        } else if (data.includes("\r\n") && !data.includes("a1 ")) {
          socket.write(`a1 LOGIN "${user}" "${pass}"\r\n`);
        }
      });
      socket.connect(143, host);
    });
  const imapPlain = await imap(plain.email, plain.password);
  const imapOtp = await imap(
    otp.email,
    `${otp.password}$${totp(otp.totpSecret as string)}`,
  );
  record(
    "A11",
    imapPlain.startsWith("a1 OK") ? "proven" : "not proven",
    `IMAP LOGIN on ${host}:143 (password-only account)`,
    imapPlain,
  );
  record(
    "A12",
    imapOtp.startsWith("a1 OK") ? "proven" : "not proven",
    `IMAP LOGIN on ${host}:143 (TOTP account, password$code)`,
    imapOtp,
  );
};

// ---------- section B ----------
const adminJmap = (
  accountId: string,
  calls: Array<[string, Record<string, unknown>, string]>,
) =>
  jmap(
    adminAuth,
    calls.map(([n, a, t]) => [n, { accountId, ...a }, t] as Call),
  );

const defaultIds = async (auth: Auth, accountId: string) => {
  const reply = await jmap(auth, [
    ["Mailbox/get", { accountId, properties: ["role"] }, "m"],
    ["Calendar/get", { accountId, properties: ["isDefault"] }, "c"],
    ["AddressBook/get", { accountId, properties: ["isDefault"] }, "b"],
  ]);
  const pick = (tag: string, test: (o: Record<string, unknown>) => boolean) =>
    (
      (first(reply, tag).list as Array<Record<string, unknown>> | undefined) ??
      []
    ).find(test)?.id as string | undefined;
  return {
    inbox: pick("m", (o) => o.role === "inbox"),
    calendar: pick("c", (o) => o.isDefault === true),
    book: pick("b", (o) => o.isDefault === true),
  };
};

const sectionBa = async (org: Account, peer: Account, peerApp: string) => {
  const ids = await defaultIds(adminAuth, org.id);
  const sess = await http("GET", `${BASE}/jmap/session`, {
    headers: { authorization: adminAuth.header },
  });
  let caps = "";
  try {
    const doc = JSON.parse(sess.text) as {
      capabilities?: Record<string, unknown>;
      accounts?: Record<string, unknown>;
    };
    caps = short({
      capabilities: Object.keys(doc.capabilities ?? {}).map((k) =>
        k.replace("urn:ietf:params:jmap:", ""),
      ),
      accounts: Object.keys(doc.accounts ?? {}).length,
    });
  } catch {
    caps = `HTTP ${sess.status} ${sess.error ?? ""}`;
  }
  record(
    "B0",
    sess.status === 200 ? "proven" : "not proven",
    "GET /jmap/session with Bearer admin key (capabilities)",
    caps,
  );

  // Seed the target account as the target itself (own credentials).
  const own: Auth = { label: "org", header: basic(org.email, org.password) };
  const seeded = await jmap(own, [
    [
      "Email/set",
      {
        accountId: org.id,
        create: {
          m: {
            mailboxIds: { [ids.inbox as string]: true },
            keywords: { $seen: true },
            from: [{ email: peer.email }],
            to: [{ email: org.email }],
            subject: "spike-v1 seed mail",
            bodyStructure: { partId: "1", type: "text/plain" },
            bodyValues: { "1": { value: "seed" } },
          },
        },
      },
      "e",
    ],
    [
      "ContactCard/set",
      {
        accountId: org.id,
        create: {
          c: {
            "@type": "Card",
            version: "1.0",
            addressBookIds: { [ids.book as string]: true },
            name: { full: "Spike Seed Contact" },
          },
        },
      },
      "k",
    ],
    [
      "CalendarEvent/set",
      {
        accountId: org.id,
        create: {
          v: {
            "@type": "Event",
            calendarIds: { [ids.calendar as string]: true },
            title: "spike-v1 seed event",
            start: "2026-12-20T09:00:00",
            duration: "PT1H",
            timeZone: "Europe/Paris",
          },
        },
      },
      "v",
    ],
  ]);
  const seedOk = ["e", "k", "v"].every(
    (t) =>
      (first(seeded, t).created as Record<string, unknown> | undefined)?.[
        ({ e: "m", k: "c", v: "v" } as Record<string, string>)[t]
      ],
  );
  say(`seed as owner: ${seedOk ? "ok" : short(seeded.raw.text, 500)}`);

  // Admin key reads the target account.
  const read = await adminJmap(org.id, [
    ["Email/query", {}, "q"],
    [
      "Email/get",
      {
        "#ids": { resultOf: "q", name: "Email/query", path: "/ids" },
        properties: ["subject"],
      },
      "g",
    ],
    ["CalendarEvent/query", {}, "cq"],
    [
      "CalendarEvent/get",
      {
        "#ids": { resultOf: "cq", name: "CalendarEvent/query", path: "/ids" },
        properties: ["title"],
      },
      "cg",
    ],
    ["ContactCard/query", {}, "kq"],
    [
      "ContactCard/get",
      {
        "#ids": { resultOf: "kq", name: "ContactCard/query", path: "/ids" },
        properties: ["name"],
      },
      "kg",
    ],
  ]);
  const text = JSON.stringify(read.responses);
  record(
    "B(a)-mail",
    text.includes("spike-v1 seed mail") ? "proven" : "not proven",
    "admin key, Email/query+get with accountId=<target>",
    short(first(read, "g").list),
  );
  record(
    "B(a)-calendar",
    text.includes("spike-v1 seed event") ? "proven" : "not proven",
    "admin key, CalendarEvent/query+get with accountId=<target>",
    short(first(read, "cg").list),
  );
  record(
    "B(a)-contacts",
    text.includes("Spike Seed Contact") ? "proven" : "not proven",
    "admin key, ContactCard/query+get with accountId=<target>",
    short(first(read, "kg").list),
  );

  // Control: another user must not read the target with their own credentials.
  const other: Auth = { label: "peer", header: basic(peer.email, peerApp) };
  const denied = await jmap(other, [
    ["Email/query", { accountId: org.id }, "q"],
  ]);
  record(
    "B(a)-control",
    JSON.stringify(denied.responses).includes("error") || denied.status >= 400
      ? "proven"
      : "not proven",
    "peer credentials (app password), Email/query with accountId=<other user>",
    `HTTP ${denied.status} ${short(denied.responses.length ? denied.responses : denied.raw.text, 200)}`,
  );
};

const listQueue = async (needle: string) => {
  const reply = await jmap(
    adminAuth,
    [["x:QueuedMessage/get", { ids: null }, "q"]],
    [USING[0], USING[1]],
  );
  const all =
    (first(reply, "q").list as Array<Record<string, unknown>> | undefined) ??
    [];
  return all.filter((m) => JSON.stringify(m).includes(needle));
};

const participants = (org: Account, peer: Account, ext: string) => ({
  o: {
    "@type": "Participant",
    name: "Organizer",
    email: org.email,
    roles: { owner: true, attendee: true },
    sendTo: { imip: `mailto:${org.email}` },
    participationStatus: "accepted",
  },
  p: {
    "@type": "Participant",
    name: "Internal",
    email: peer.email,
    roles: { attendee: true },
    sendTo: { imip: `mailto:${peer.email}` },
    participationStatus: "needs-action",
    expectReply: true,
  },
  x: {
    "@type": "Participant",
    name: "External",
    email: ext,
    roles: { attendee: true },
    sendTo: { imip: `mailto:${ext}` },
    participationStatus: "needs-action",
    expectReply: true,
  },
});

const sectionBb = async (org: Account, peer: Account) => {
  const ext = `${PREFIX}ext-${randomWord(3)}@spike-v1.invalid`;
  const ids = await defaultIds(adminAuth, org.id);
  const variants: Array<[string, Auth, Record<string, unknown>]> = [
    ["admin key with accountId=<organizer>", adminAuth, {}],
    [
      "organizer own credentials (Basic)",
      { label: "org", header: basic(org.email, org.password) },
      { sendSchedulingMessages: true },
    ],
  ];
  for (const [label, auth, extra] of variants) {
    const title = `spike-v1 invite ${randomWord(2)}`;
    const reply = await jmap(auth, [
      [
        "CalendarEvent/set",
        {
          accountId: org.id,
          ...extra,
          create: {
            ev: {
              "@type": "Event",
              calendarIds: { [ids.calendar as string]: true },
              title,
              start: "2026-12-21T10:00:00",
              duration: "PT1H",
              timeZone: "Europe/Paris",
              replyTo: { imip: `mailto:${org.email}` },
              participants: participants(org, peer, ext),
            },
          },
        },
        "e",
      ],
    ]);
    const made = (
      first(reply, "e").created as Record<string, unknown> | undefined
    )?.ev;
    say(
      `B(b) create via ${label}: ${made ? "created" : short(reply.raw.text, 400)}`,
    );
    let mail = "";
    let event = "";
    for (let i = 0; i < 6 && !mail && !event; i++) {
      await sleep(2500);
      const seen = await adminJmap(peer.id, [
        ["Email/query", {}, "q"],
        [
          "Email/get",
          {
            "#ids": { resultOf: "q", name: "Email/query", path: "/ids" },
            properties: ["subject", "from"],
          },
          "g",
        ],
        ["CalendarEvent/query", {}, "cq"],
        [
          "CalendarEvent/get",
          {
            "#ids": {
              resultOf: "cq",
              name: "CalendarEvent/query",
              path: "/ids",
            },
            properties: ["title"],
          },
          "cg",
        ],
      ]);
      const inbox = JSON.stringify(first(seen, "g").list ?? []);
      const cal = JSON.stringify(first(seen, "cg").list ?? []);
      if (inbox.includes(title) || inbox.includes("nvitation")) mail = inbox;
      if (cal.includes(title)) event = cal;
    }
    record(
      `B(b)-internal-${label.startsWith("admin") ? "admin" : "owner"}`,
      mail || event ? "proven" : "not proven",
      `CalendarEvent/set via ${label}; read the internal participant's mailbox and calendar`,
      mail || event
        ? `mail=${short(mail, 200)} event=${short(event, 200)}`
        : "nothing received after 15 s",
    );
    const queued = await listQueue("spike-v1.invalid");
    record(
      `B(b)-external-${label.startsWith("admin") ? "admin" : "owner"}`,
      queued.length ? "proven" : "not proven",
      `outbound queue after CalendarEvent/set via ${label} (participant at an unresolvable .invalid address, nothing leaves)`,
      queued.length
        ? short(
            queued.map((m) => ({
              status: m.status,
              size: m.size,
              retry: m.nextRetry ?? m.retryNum,
            })),
            300,
          )
        : "no queued message for the external participant",
    );
  }
  // Remove the queued test messages so nothing is retried.
  const leftovers = await listQueue("spike-v1.invalid");
  if (leftovers.length)
    await jmap(
      adminAuth,
      [["x:QueuedMessage/set", { destroy: leftovers.map((m) => m.id) }, "d"]],
      [USING[0], USING[1]],
    );
};

const sectionBd = async (org: Account, peer: Account, peerApp: string) => {
  const created = await adminJmap(org.id, [
    [
      "AddressBook/set",
      {
        create: {
          b: {
            name: "spike-v1 shared book",
            shareWith: {
              [peer.id]: {
                mayRead: true,
                mayWrite: true,
                mayDelete: false,
                mayShare: false,
              },
            },
          },
        },
      },
      "b",
    ],
  ]);
  const book = (
    first(created, "b").created as Record<string, { id: string }> | undefined
  )?.b;
  const notCreated = first(created, "b").notCreated;
  say(
    `B(d) create shared book: ${book ? `id ${book.id}` : short(notCreated ?? created.raw.text, 400)}`,
  );
  if (!book) {
    record(
      "B(d)",
      "not proven",
      "AddressBook/set with shareWith on the organizer account (admin key)",
      short(notCreated ?? created.raw.text, 400),
    );
    return;
  }
  await adminJmap(org.id, [
    [
      "ContactCard/set",
      {
        create: {
          c: {
            "@type": "Card",
            version: "1.0",
            addressBookIds: { [book.id]: true },
            name: { full: "Spike Shared Contact" },
          },
        },
      },
      "k",
    ],
  ]);
  const own: Auth = { label: "peer", header: basic(peer.email, peerApp) };
  const sess = await http("GET", `${BASE}/jmap/session`, {
    headers: { authorization: own.header },
  });
  let accounts = "";
  try {
    accounts = short(
      Object.keys(
        (JSON.parse(sess.text) as { accounts: Record<string, unknown> })
          .accounts,
      ),
    );
  } catch {
    accounts = `HTTP ${sess.status}`;
  }
  const seen = await jmap(own, [
    ["AddressBook/get", { accountId: org.id }, "b"],
    ["ContactCard/query", { accountId: org.id }, "q"],
    [
      "ContactCard/get",
      {
        accountId: org.id,
        "#ids": { resultOf: "q", name: "ContactCard/query", path: "/ids" },
        properties: ["name"],
      },
      "g",
    ],
  ]);
  const text = JSON.stringify(seen.responses);
  record(
    "B(d)",
    text.includes("Spike Shared Contact") &&
      text.includes("spike-v1 shared book")
      ? "proven"
      : "not proven",
    "peer own credentials (app password): AddressBook/get and ContactCard/get with accountId=<owner> after shareWith",
    `session accounts=${accounts}; books=${short(first(seen, "b").list, 250)}; cards=${short(first(seen, "g").list, 200)}`,
  );
};

// ---------- B(c): DAV under the CRM host ----------
const sectionBc = async (peer: Account, peerApp: string) => {
  const url = (path: string) => `https://${DAV_HOST}${path}`;
  const hosts = (text: string) =>
    short([
      ...new Set(
        [...text.matchAll(/https?:\/\/([A-Za-z0-9.-]+)/g)].map((m) => m[1]),
      ),
    ]);
  for (const kind of ["caldav", "carddav"]) {
    const r = await http("GET", url(`/.well-known/${kind}`));
    record(
      `B(c)-wellknown-${kind}`,
      r.status >= 300 && r.status < 400 && Boolean(r.headers.location)
        ? "proven"
        : "not proven",
      `GET https://${DAV_HOST}/.well-known/${kind} (no redirect followed)`,
      `HTTP ${r.status} location=${r.headers.location ?? "none"} ${r.error ?? ""}`,
    );
  }
  const auth = {
    authorization: basic(peer.email, peerApp),
    depth: "0",
    "content-type": "application/xml",
  };
  const propfind = `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="urn:ietf:params:xml:ns:carddav"><d:prop><d:current-user-principal/><c:calendar-home-set/><a:addressbook-home-set/></d:prop></d:propfind>`;
  for (const path of [
    "/dav/cal/",
    "/dav/card/",
    "/dav/pal/",
    "/.well-known/caldav",
  ]) {
    const r = await http("PROPFIND", url(path), {
      headers: auth,
      body: propfind,
    });
    record(
      `B(c)-propfind${path}`,
      r.status === 207 ? "proven" : "not proven",
      `PROPFIND https://${DAV_HOST}${path} Basic email:app password`,
      `HTTP ${r.status} ${r.error ?? ""} hrefs=${short(
        [...r.text.matchAll(/<[A-Za-z0-9:]*href>([^<]+)</g)].map((m) => m[1]),
        300,
      )} hosts-in-body=${hosts(r.text)} location=${r.headers.location ?? ""}`,
    );
  }
  const bad = await http("PROPFIND", url("/dav/cal/"), {
    headers: { ...auth, authorization: basic(peer.email, `${peerApp}x`) },
    body: propfind,
  });
  record(
    "B(c)-wrong-password",
    bad.status === 401 ? "proven" : "not proven",
    `PROPFIND https://${DAV_HOST}/dav/cal/ with a wrong app password`,
    `HTTP ${bad.status} ${bad.error ?? ""}`,
  );
  for (const path of [
    "/login",
    "/admin",
    "/account",
    "/jmap/session",
    "/auth/token",
  ]) {
    const r = await http("GET", url(path));
    record(
      `B(c)-closed${path}`,
      r.headers.server?.toLowerCase().includes("stalwart") ||
        r.headers["www-authenticate"]
        ? "not proven"
        : "proven",
      `GET https://${DAV_HOST}${path} (must not reach Stalwart)`,
      `HTTP ${r.status} content-type=${r.headers["content-type"] ?? ""} server=${r.headers.server ?? ""} www-authenticate=${r.headers["www-authenticate"] ?? ""} ${r.error ?? ""}`,
    );
  }
};

// ---------- cleanup ----------
const cleanup = async () => {
  const swept = await jmap(
    adminAuth,
    [
      [
        "x:Account/get",
        { ids: null, properties: ["name", "description"] },
        "a",
      ],
    ],
    [USING[0], USING[1]],
  );
  const leftovers = (
    (first(swept, "a").list as
      | Array<{ id: string; name: string; description: string | null }>
      | undefined) ?? []
  )
    .filter((a) => a.name.startsWith(PREFIX) && a.description === DESCRIPTION)
    .map((a) => a.id);
  const ids = [...new Set([...created, ...leftovers])];
  if (ids.length)
    await jmap(
      adminAuth,
      [["x:Account/set", { destroy: ids }, "d"]],
      [USING[0], USING[1]],
    );
  const queued = await listQueue("spike-v1");
  if (queued.length)
    await jmap(
      adminAuth,
      [["x:QueuedMessage/set", { destroy: queued.map((m) => m.id) }, "d"]],
      [USING[0], USING[1]],
    );
  const check = await jmap(
    adminAuth,
    [["x:Account/get", { ids }, "a"]],
    [USING[0], USING[1]],
  );
  const gone =
    ((first(check, "a").notFound as string[] | undefined) ?? []).length ===
    ids.length;
  say(
    `CLEANUP ${gone ? "OK" : "INCOMPLETE"}: destroyed ${ids.length} disposable account(s) [${ids.join(",")}], get returns notFound for all: ${gone}`,
  );
  if (!gone) process.exitCode = 1;
};

// ---------- main ----------
const main = async () => {
  const domains = await adminSet([
    ["x:Domain/get", { ids: null, properties: ["name"] }, "d"],
  ]);
  const domainId = (
    (first(domains, "d").list as
      Array<{ id: string; name: string }> | undefined) ?? []
  ).find((d) => d.name === DOMAIN)?.id;
  if (!domainId)
    throw new Error(
      `domain ${DOMAIN} not found (admin key rejected? HTTP ${domains.status})`,
    );

  const plain = await createAccount(domainId, "plain", false);
  const otp = await createAccount(domainId, "totp", true);
  say(`accounts created: ${plain.id}, ${otp.id}`);
  const otpApp = await createAppPassword(otp);
  const plainApp = await createAppPassword(plain);

  const steps: Array<[string, () => Promise<void>]> = [
    ["A", () => sectionA(plain, otp, otpApp)],
    ["B(a)", () => sectionBa(plain, otp, otpApp)],
    ["B(b)", () => sectionBb(plain, otp)],
    ["B(d)", () => sectionBd(plain, otp, otpApp)],
    ["B(c)", () => sectionBc(plain, plainApp)],
  ];
  for (const [name, run] of steps) {
    try {
      await run();
    } catch (error) {
      say(`STEP ${name} FAILED: ${(error as Error).message}`);
    }
  }
};

try {
  await main();
} catch (error) {
  say(`FATAL: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  try {
    await cleanup();
  } catch (error) {
    say(`CLEANUP FAILED: ${(error as Error).message}`);
    process.exitCode = 1;
  }
  say(`SUMMARY ${results.length} results`);
}
