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

import { createHash, createHmac, randomBytes } from "node:crypto";
import { Socket } from "node:net";
import { networkInterfaces } from "node:os";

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
  return {
    status: reply.status,
    username,
    error: reply.error,
    body: short(reply.text, 420),
    www: reply.headers["www-authenticate"] ?? "",
  };
};

// ---------- internal sign-in endpoint (POST /api/auth, used by Stalwart's own login page) ----------
const OAUTH_REDIRECT = "http://127.0.0.1:9/spike-v1";
let oauthClientId = "";
const ensureOauthClient = async (): Promise<string> => {
  if (oauthClientId) return oauthClientId;
  const clientId = `${PREFIX}client-${randomWord(3)}`;
  const reply = await adminSet([
    [
      "x:OAuthClient/set",
      {
        create: {
          c: {
            clientId,
            description: DESCRIPTION,
            redirectUris: { [OAUTH_REDIRECT]: true },
            grantTypes: { authorizationCode: true },
          },
        },
      },
      "c",
    ],
  ]);
  const made = (first(reply).created as Record<string, unknown> | undefined)?.c;
  if (!made)
    throw new Error(
      `oauth client creation failed: ${short(reply.raw.text, 300)}`,
    );
  oauthClientId = clientId;
  return clientId;
};

// Verifies a credential through the sign-in endpoint. Only the response type is
// kept: the redirect location carries an authorization code and is never logged.
const signIn = async (user: string, secret: string, mfaToken?: string) => {
  const clientId = await ensureOauthClient();
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: OAUTH_REDIRECT,
    scope: "openid",
    state: randomWord(4),
    nonce: randomWord(4),
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  const reply = await http("POST", `${BASE}/api/auth`, {
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      type: "authCode",
      accountName: user,
      accountSecret: secret,
      query,
      ...(mfaToken ? { mfaToken } : {}),
    }),
  });
  let type = "";
  let description = "";
  try {
    const doc = JSON.parse(reply.text) as {
      type?: string;
      description?: string;
    };
    type = doc.type ?? "";
    description = doc.description ?? "";
  } catch {
    /* not JSON */
  }
  return { status: reply.status, type, description, error: reply.error };
};

const sectionAuth = async (plain: Account, otp: Account, otpApp: string) => {
  const show = (r: {
    status: number;
    type: string;
    description: string;
    error?: string;
  }) =>
    `HTTP ${r.status} type=${r.type || "?"}${r.description ? ` description=${short(r.description, 120)}` : ""}${r.error ? ` ${r.error}` : ""}`;
  // "consentRequired" is a valid sign-in that only lacks the consent click of the OAuth client.
  const accepted = (type: string) =>
    type === "authenticated" ||
    type === "redirect" ||
    type === "consentRequired";
  const totpSecret = otp.totpSecret as string;

  const ok = await signIn(plain.email, plain.password);
  record(
    "A16",
    accepted(ok.type) ? "proven" : "not proven",
    "POST /api/auth {type:authCode, accountName, accountSecret, query} (password-only account, correct password)",
    show(ok),
  );
  const bad = await signIn(plain.email, `${plain.password}x`);
  record(
    "A17",
    bad.type === "failure" ? "proven" : "not proven",
    "POST /api/auth, wrong password",
    show(bad),
  );
  const unknown = await signIn(
    `${PREFIX}nobody-${randomWord(3)}@${DOMAIN}`,
    "whatever-12345",
  );
  record(
    "A18",
    unknown.type === "failure" && unknown.type === bad.type
      ? "proven"
      : "not proven",
    "POST /api/auth, unknown account (same answer as a wrong password?)",
    show(unknown),
  );
  const noCode = await signIn(otp.email, otp.password);
  record(
    "A19",
    noCode.type === "mfaRequired" ? "proven" : "not proven",
    "POST /api/auth, TOTP account, correct password, no mfaToken",
    show(noCode),
  );
  const wrongPassTotp = await signIn(
    otp.email,
    `${otp.password}x`,
    totp(totpSecret),
  );
  record(
    "A20",
    wrongPassTotp.type === "failure" ? "proven" : "not proven",
    "POST /api/auth, TOTP account, wrong password with a valid code",
    show(wrongPassTotp),
  );
  const good = await signIn(otp.email, otp.password, totp(totpSecret));
  record(
    "A21",
    accepted(good.type) ? "proven" : "not proven",
    "POST /api/auth, TOTP account, correct password + mfaToken (current code)",
    show(good),
  );
  const wrongCode = await signIn(otp.email, otp.password, totp(totpSecret, 7));
  record(
    "A22",
    wrongCode.type !== "" && !accepted(wrongCode.type)
      ? "proven"
      : "not proven",
    "POST /api/auth, TOTP account, correct password + wrong mfaToken",
    show(wrongCode),
  );
  const replay = await signIn(otp.email, otp.password, totp(totpSecret));
  record(
    "A23",
    "proven",
    "POST /api/auth, TOTP account, same code replayed (informational: is a used code refused?)",
    show(replay),
  );
  const viaApp = await signIn(otp.email, otpApp);
  record(
    "A24",
    viaApp.type !== "" && !accepted(viaApp.type) ? "proven" : "not proven",
    "POST /api/auth, TOTP account, an app password as accountSecret (must not sign in)",
    show(viaApp),
  );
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
    noCode.status === 401 || noCode.status === 402 ? "proven" : "not proven",
    "GET /jmap/session, Basic email:password on a TOTP account (no code)",
    `${show(noCode)} body=${noCode.body} www-authenticate=${noCode.www} (401/402 = TOTP enforced; 200 = TOTP silently ignored)`,
  );

  const code = totp(otp.totpSecret as string);
  // Each wrong attempt counts toward Stalwart's ban threshold (see the allow-list step), so only
  // the two usual separators are tried here; the exploratory run covered more.
  const forms: Array<[string, string]> = [
    ["password$code", `${otp.password}$${code}`],
    ["password:code", `${otp.password}:${code}`],
  ];
  let working = "";
  for (const [label, pass] of forms) {
    secrets.add(pass);
    const r = await sessionCheck(otp.email, pass);
    record(
      `A5-${label}`,
      r.status === 200 && r.username === otp.email ? "proven" : "not proven",
      `GET /jmap/session, Basic email:${label} (correct current TOTP code)`,
      `${show(r)} body=${r.body}`,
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
  const wrongOnTotp = await sessionCheck(otp.email, `${otp.password}x`);
  record(
    "A13",
    wrongOnTotp.status === 401 ? "proven" : "not proven",
    "GET /jmap/session, Basic email:wrong password on the TOTP account (does 402 only follow a correct password?)",
    `${show(wrongOnTotp)}`,
  );
  for (const [method, path, body] of [
    ["GET", "/login", ""],
    ["GET", "/auth", ""],
    ["GET", "/auth/code", ""],
    [
      "POST",
      "/auth/code",
      JSON.stringify({
        type: "authenticate",
        client_id: "spike",
        redirect_uri: "urn:ietf:wg:oauth:2.0:oob",
        username: plain.email,
        password: plain.password,
      }),
    ],
  ] as Array<[string, string, string]>) {
    const r = await http(method, `${BASE}${path}`, {
      headers: { "content-type": "application/json" },
      body: body || undefined,
    });
    record(
      `A14-${method}${path}`,
      "proven",
      `${method} ${path} (internal endpoint discovery, informational)`,
      `HTTP ${r.status} content-type=${r.headers["content-type"] ?? ""} body=${short(r.text, 260)}`,
    );
  }
  // The internal sign-in page shows how Stalwart's own login talks to the server.
  const login = await http("GET", `${BASE}/login`);
  const assets = [
    ...login.text.matchAll(/(?:src|href)="([^"]+\.(?:js|mjs|wasm|json))"/g),
  ].map((m) => m[1]);
  say(`A15 /login assets: ${short(assets, 300)}`);
  say(
    `A15 /login inline: ${short(login.text.replace(/<style[\s\S]*?<\/style>/g, ""), 900)}`,
  );
  for (const asset of assets.slice(0, 4)) {
    const url = asset.startsWith("http")
      ? asset
      : `${BASE}${asset.startsWith("/") ? "" : "/"}${asset}`;
    if (!url.startsWith(BASE)) continue;
    const r = await http("GET", url);
    const hits = [
      ...r.text.matchAll(
        /[^;{}]{0,60}(?:fetch\(|\/auth\/[a-z-]+|mfa|totp|otp)[^;{}]{0,120}/gi,
      ),
    ]
      .map((m) => m[0].replace(/\s+/g, " ").trim())
      .filter((line, i, all) => all.indexOf(line) === i)
      .slice(0, 18);
    say(
      `A15 ${asset}: HTTP ${r.status} ${r.text.length} bytes; matches: ${short(hits, 1800)}`,
    );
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
          resolve(/^a1 (OK|NO|BAD).*$/m.exec(data)?.[0] ?? "");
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

const sectionBb = async (
  org: Account,
  peer: Account,
  guest: Account,
  orgApp: string,
) => {
  const ext = `${PREFIX}ext-${randomWord(3)}@spike-v1.invalid`;
  const ids = await defaultIds(adminAuth, org.id);
  const own: Auth = {
    label: "org",
    header: basic(org.email, org.password),
  };
  const ownCall = (calls: Call[]) => jmap(own, calls);

  const identities = await ownCall([
    ["ParticipantIdentity/get", { accountId: org.id }, "i"],
  ]);
  say(
    `B(b) ParticipantIdentity/get as organizer: ${short(identities.raw.text, 400)}`,
  );

  const mailboxOf = async (account: Account) => {
    const seen = await adminJmap(account.id, [
      ["Email/query", {}, "q"],
      [
        "Email/get",
        {
          "#ids": { resultOf: "q", name: "Email/query", path: "/ids" },
          properties: ["subject", "preview"],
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
    ]);
    return {
      mails: (first(seen, "g").list ?? []) as Array<{
        subject?: string;
        preview?: string;
      }>,
      events: (first(seen, "cg").list ?? []) as Array<{ title?: string }>,
    };
  };
  const dsnCount = async () =>
    (await mailboxOf(org)).mails.filter((m) =>
      /failed to deliver|undeliver|delivery status/i.test(m.subject ?? ""),
    ).length;

  const watch = async (title: string, dsnBefore: number) => {
    let peerGot = "";
    let guestGot = "";
    let dsn = 0;
    let queued: Array<Record<string, unknown>> = [];
    for (let i = 0; i < 8; i++) {
      await sleep(2500);
      const [p, g] = [await mailboxOf(peer), await mailboxOf(guest)];
      const find = (box: typeof p) =>
        box.mails.some((m) => (m.subject ?? "").includes(title)) ||
        box.events.some((e) => (e.title ?? "").includes(title))
          ? `mail=${box.mails.filter((m) => (m.subject ?? "").includes(title)).length} event=${box.events.filter((e) => (e.title ?? "").includes(title)).length}`
          : "";
      peerGot = find(p);
      guestGot = find(g);
      dsn = (await dsnCount()) - dsnBefore;
      queued = await listQueue("spike-v1.invalid");
      if (peerGot && guestGot && (dsn > 0 || queued.length)) break;
      if (i >= 4 && !peerGot && !guestGot) break;
    }
    return { peerGot, guestGot, dsn, queued };
  };

  const report = async (
    id: string,
    title: string,
    sentVia: string,
    dsnBefore: number,
  ) => {
    const got = await watch(title, dsnBefore);
    record(
      `B(b)-${id}-internal`,
      got.peerGot ? "proven" : "not proven",
      `${sentVia}; read the internal participant's mailbox and calendar`,
      got.peerGot || "nothing received",
    );
    record(
      `B(b)-${id}-external-local`,
      got.guestGot ? "proven" : "not proven",
      `${sentVia}; read the mailbox of the non-user participant (disposable account at ${DOMAIN})`,
      got.guestGot || "nothing received",
    );
    record(
      `B(b)-${id}-outbound`,
      got.queued.length || got.dsn > 0 ? "proven" : "not proven",
      `${sentVia}; outbound queue or failure notice for a participant at an unresolvable .invalid address (nothing leaves)`,
      got.dsn > 0
        ? `${got.dsn} failure notice(s) in the organizer mailbox`
        : got.queued.length
          ? short(
              got.queued.map((m) => ({ status: m.status, size: m.size })),
              300,
            )
          : "no queued message and no failure notice",
    );
    const leftovers = await listQueue("spike-v1.invalid");
    if (leftovers.length)
      await jmap(
        adminAuth,
        [["x:QueuedMessage/set", { destroy: leftovers.map((m) => m.id) }, "d"]],
        [USING[0], USING[1]],
      );
  };

  type Variant = [string, Record<string, unknown>, Record<string, unknown>];
  const person = (
    who: Account | string,
    name: string,
    owner: boolean,
    withSendTo: boolean,
    withCalendarAddress = false,
  ) => {
    const email = typeof who === "string" ? who : who.email;
    return {
      "@type": "Participant",
      name,
      email,
      roles: owner ? { owner: true, attendee: true } : { attendee: true },
      ...(withSendTo ? { sendTo: { imip: `mailto:${email}` } } : {}),
      ...(withCalendarAddress ? { calendarAddress: `mailto:${email}` } : {}),
      participationStatus: owner ? "accepted" : "needs-action",
      ...(owner ? {} : { expectReply: true }),
    };
  };
  const variants: Variant[] = [
    [
      "v1 replyTo + sendTo, sendSchedulingMessages",
      { sendSchedulingMessages: true },
      {
        replyTo: { imip: `mailto:${org.email}` },
        participants: {
          o: person(org, "Organizer", true, true),
          p: person(peer, "Internal", false, true),
          g: person(guest, "Guest", false, true),
          x: person(ext, "External", false, true),
        },
      },
    ],
    [
      "v4 calendarAddress + sendTo + replyTo",
      {},
      {
        replyTo: { imip: `mailto:${org.email}` },
        participants: {
          o: person(org, "Organizer", true, true, true),
          p: person(peer, "Internal", false, true, true),
          g: person(guest, "Guest", false, true, true),
          x: person(ext, "External", false, true, true),
        },
      },
    ],
    [
      "v5 calendarAddress only",
      {},
      {
        participants: {
          o: person(org, "Organizer", true, false, true),
          p: person(peer, "Internal", false, false, true),
          g: person(guest, "Guest", false, false, true),
          x: person(ext, "External", false, false, true),
        },
      },
    ],
  ];
  for (const [label, extra, body] of variants) {
    const title = `spike-v1 invite ${randomWord(2)}`;
    const dsnBefore = await dsnCount();
    const reply = await ownCall([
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
              ...body,
            },
          },
        },
        "e",
      ],
    ]);
    const made = (
      first(reply, "e").created as Record<string, unknown> | undefined
    )?.ev;
    say(`B(b) JMAP ${label}: ${made ? "created" : short(reply.raw.text, 400)}`);
    await report(
      `jmap-${label.split(" ")[0]}`,
      title,
      `CalendarEvent/set as the organizer, ${label}`,
      dsnBefore,
    );
  }

  // The same two fallbacks, once as the organizer and once with the administration key.
  const actors = [
    {
      key: "organizer",
      label: "the organizer's own credentials",
      dav: basic(org.email, orgApp),
      call: ownCall,
    },
    {
      key: "admin",
      label: "the administration key acting on the organizer account",
      dav: bearer(ADMIN_KEY),
      call: (calls: Call[]) => jmap(adminAuth, calls),
    },
  ];

  // Fallback 1: CalDAV PUT with ORGANIZER and ATTENDEE (implicit scheduling).
  for (const actor of actors) {
    const title = `spike-v1 caldav ${actor.key} ${randomWord(2)}`;
    const dsnBefore = await dsnCount();
    const uid = `${randomWord(8)}@spike-v1`;
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//spike-v1//EN",
      "BEGIN:VEVENT",
      `UID:${uid}`,
      "DTSTAMP:20261130T100000Z",
      "DTSTART:20261222T100000Z",
      "DTEND:20261222T110000Z",
      `SUMMARY:${title}`,
      `ORGANIZER;CN=Organizer:mailto:${org.email}`,
      `ATTENDEE;PARTSTAT=ACCEPTED;CN=Organizer:mailto:${org.email}`,
      `ATTENDEE;RSVP=TRUE;PARTSTAT=NEEDS-ACTION;CN=Internal:mailto:${peer.email}`,
      `ATTENDEE;RSVP=TRUE;PARTSTAT=NEEDS-ACTION;CN=Guest:mailto:${guest.email}`,
      `ATTENDEE;RSVP=TRUE;PARTSTAT=NEEDS-ACTION;CN=External:mailto:${ext}`,
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
    const home = `${BASE}/dav/cal/${encodeURIComponent(org.email)}/`;
    const listing = await http("PROPFIND", home, {
      headers: {
        authorization: actor.dav,
        depth: "1",
        "content-type": "application/xml",
      },
      body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>',
    });
    const hrefs = [
      ...listing.text.matchAll(/<[A-Za-z0-9:]*href>([^<]+)</g),
    ].map((m) => m[1]);
    say(
      `B(b) CalDAV home listing (${actor.key}): HTTP ${listing.status} ${short(hrefs, 300)}`,
    );
    const target =
      hrefs.find((h) => h !== new URL(home).pathname && h.endsWith("/")) ??
      `${new URL(home).pathname}default/`;
    const put = await http("PUT", `${BASE}${target}${uid}.ics`, {
      headers: {
        authorization: actor.dav,
        "content-type": "text/calendar; charset=utf-8",
      },
      body: ics,
    });
    say(
      `B(b) CalDAV PUT (${actor.key}) ${target}: HTTP ${put.status} ${short(put.text, 200)}`,
    );
    await report(
      `caldav-${actor.key}`,
      title,
      `CalDAV PUT with ORGANIZER/ATTENDEE using ${actor.label}`,
      dsnBefore,
    );
  }

  // Fallback 2: iMIP, a text/calendar REQUEST mailed from the organizer account.
  for (const actor of actors) {
    const title = `spike-v1 imip ${actor.key} ${randomWord(2)}`;
    const dsnBefore = await dsnCount();
    const uid = `${randomWord(8)}@spike-v1`;
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//spike-v1//EN",
      "METHOD:REQUEST",
      "BEGIN:VEVENT",
      `UID:${uid}`,
      "DTSTAMP:20261130T100000Z",
      "DTSTART:20261223T100000Z",
      "DTEND:20261223T110000Z",
      `SUMMARY:${title}`,
      `ORGANIZER;CN=Organizer:mailto:${org.email}`,
      `ATTENDEE;RSVP=TRUE;PARTSTAT=NEEDS-ACTION;CN=Internal:mailto:${peer.email}`,
      `ATTENDEE;RSVP=TRUE;PARTSTAT=NEEDS-ACTION;CN=Guest:mailto:${guest.email}`,
      `ATTENDEE;RSVP=TRUE;PARTSTAT=NEEDS-ACTION;CN=External:mailto:${ext}`,
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
    const drafts = await actor.call([
      ["Mailbox/get", { accountId: org.id, properties: ["role"] }, "m"],
      ["Identity/get", { accountId: org.id }, "i"],
    ]);
    const mailboxes =
      (first(drafts, "m").list as Array<Record<string, unknown>> | undefined) ??
      [];
    const draftsId = mailboxes.find((m) => m.role === "drafts")?.id as string;
    const identityId = ((first(drafts, "i").list as
      Array<Record<string, unknown>> | undefined) ?? [])[0]?.id as
      string | undefined;
    const sent = await actor.call([
      [
        "Email/set",
        {
          accountId: org.id,
          create: {
            m: {
              mailboxIds: { [draftsId]: true },
              keywords: { $draft: true },
              from: [{ email: org.email }],
              to: [
                { email: peer.email },
                { email: guest.email },
                { email: ext },
              ],
              subject: title,
              bodyStructure: {
                type: "text/calendar",
                partId: "1",
              },
              bodyValues: { "1": { value: ics } },
            },
          },
        },
        "e",
      ],
      [
        "EmailSubmission/set",
        {
          accountId: org.id,
          create: {
            s: {
              emailId: "#m",
              identityId,
              envelope: {
                mailFrom: { email: org.email },
                rcptTo: [
                  { email: peer.email },
                  { email: guest.email },
                  { email: ext },
                ],
              },
            },
          },
        },
        "s",
      ],
    ]);
    say(`B(b) iMIP submission (${actor.key}): ${short(sent.raw.text, 500)}`);
    await report(
      `imip-${actor.key}`,
      title,
      `iMIP email (text/calendar, REQUEST) sent through EmailSubmission using ${actor.label}`,
      dsnBefore,
    );
  }

  // Late failure notices: the outbound attempts may only be reported after a while.
  await sleep(20_000);
  const notices = (await mailboxOf(org)).mails.filter((m) =>
    /failed to deliver|undeliver|delivery status/i.test(m.subject ?? ""),
  );
  record(
    "B(b)-outbound-total",
    notices.length > 0 ? "proven" : "not proven",
    "failure notices in the organizer mailbox 20 s after the last send (CalDAV and iMIP, organizer and admin key, all addressed the .invalid participant)",
    `${notices.length} notice(s): ${short(
      notices.map((m) => (m.preview ?? "").slice(0, 140)),
      500,
    )}`,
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

// ---------- own address: allow-list and ban probe ----------
// Stalwart bans an address permanently after 100 failed sign-ins per day
// (x:Security authBanRate, no authBanPeriod). The CRM calls Stalwart from one address, so
// a ban would lock out the whole CRM, administration calls included.
let ownIp = "";
const allowOwnIp = async () => {
  const prefix = new URL(BASE).hostname.split(".").slice(0, 3).join(".");
  ownIp =
    Object.values(networkInterfaces())
      .flat()
      .find((i) => i?.family === "IPv4" && i.address.startsWith(`${prefix}.`))
      ?.address ?? "";
  if (!ownIp) {
    say("allow-list: own address not found, skipped");
    return;
  }
  const reply = await adminSet([
    [
      "x:AllowedIp/set",
      { create: { a: { address: ownIp, reason: DESCRIPTION } } },
      "a",
    ],
  ]);
  const made = (first(reply).created as Record<string, unknown> | undefined)?.a;
  say(`allow-list: ${made ? `added ${ownIp}` : short(reply.raw.text, 300)}`);
};

const banProbe = async () => {
  if (!ownIp) return;
  const user = `${PREFIX}ban-probe-${randomWord(3)}@${DOMAIN}`;
  let banned = 0;
  let status = 401;
  for (let attempt = 1; attempt <= 120 && !banned; attempt++) {
    const r = await sessionCheck(user, `wrong-${randomWord(6)}`);
    status = r.status;
    if (r.status !== 401) banned = attempt;
  }
  record(
    "A25",
    banned ? "not proven" : "proven",
    "120 consecutive wrong passwords (unknown account) from the allow-listed address, GET /jmap/session",
    banned
      ? `attempt ${banned} answered HTTP ${status}: the allow-list does not protect against the ban`
      : "all 401, no ban (the default threshold is 100 failures per day)",
  );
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
  const clients = await jmap(
    adminAuth,
    [
      [
        "x:OAuthClient/get",
        { ids: null, properties: ["clientId", "description"] },
        "c",
      ],
    ],
    [USING[0], USING[1]],
  );
  const clientIds = (
    (first(clients, "c").list as
      | Array<{ id: string; clientId: string; description: string | null }>
      | undefined) ?? []
  )
    .filter(
      (c) => c.clientId.startsWith(PREFIX) && c.description === DESCRIPTION,
    )
    .map((c) => c.id);
  if (clientIds.length)
    await jmap(
      adminAuth,
      [["x:OAuthClient/set", { destroy: clientIds }, "d"]],
      [USING[0], USING[1]],
    );
  const allowed = await jmap(
    adminAuth,
    [["x:AllowedIp/get", { ids: null }, "a"]],
    [USING[0], USING[1]],
  );
  const allowedIds = (
    (first(allowed, "a").list as
      Array<{ id: string; reason: string | null }> | undefined) ?? []
  )
    .filter((a) => a.reason === DESCRIPTION)
    .map((a) => a.id);
  if (allowedIds.length)
    await jmap(
      adminAuth,
      [["x:AllowedIp/set", { destroy: allowedIds }, "d"]],
      [USING[0], USING[1]],
    );
  if (ownIp) {
    const blocked = await jmap(
      adminAuth,
      [["x:BlockedIp/get", { ids: null }, "b"]],
      [USING[0], USING[1]],
    );
    const blockedIds = (
      (first(blocked, "b").list as
        Array<{ id: string; address: string }> | undefined) ?? []
    )
      .filter((b) => b.address === ownIp)
      .map((b) => b.id);
    if (blockedIds.length)
      await jmap(
        adminAuth,
        [["x:BlockedIp/set", { destroy: blockedIds }, "d"]],
        [USING[0], USING[1]],
      );
  }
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
  const clientCheck = clientIds.length
    ? await jmap(
        adminAuth,
        [["x:OAuthClient/get", { ids: clientIds }, "c"]],
        [USING[0], USING[1]],
      )
    : undefined;
  const clientsGone = clientCheck
    ? ((first(clientCheck, "c").notFound as string[] | undefined) ?? [])
        .length === clientIds.length
    : true;
  say(
    `CLEANUP ${gone && clientsGone ? "OK" : "INCOMPLETE"}: destroyed ${ids.length} disposable account(s) [${ids.join(",")}] and ${clientIds.length} OAuth client(s); get returns notFound for all: ${gone && clientsGone}`,
  );
  if (!gone || !clientsGone) process.exitCode = 1;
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

  await allowOwnIp();
  const plain = await createAccount(domainId, "plain", false);
  const otp = await createAccount(domainId, "totp", true);
  const guest = await createAccount(domainId, "guest", false);
  say(`accounts created: ${plain.id}, ${otp.id}, ${guest.id}`);
  const otpApp = await createAppPassword(otp);
  const plainApp = await createAppPassword(plain);

  const steps: Array<[string, () => Promise<void>]> = [
    ["A", () => sectionA(plain, otp, otpApp)],
    ["A-auth", () => sectionAuth(plain, otp, otpApp)],
    ["B(a)", () => sectionBa(plain, otp, otpApp)],
    ["B(b)", () => sectionBb(plain, otp, guest, plainApp)],
    ["B(d)", () => sectionBd(plain, otp, otpApp)],
    ["B(c)", () => sectionBc(plain, plainApp)],
    ["A-ban", banProbe],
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
