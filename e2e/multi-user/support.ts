import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ACCOUNTS,
  DEFAULT_PASSWORD,
  type E2eAccount,
} from "./fixture/accounts.ts";

// Shared by the global setup and the specs. Everything goes through the HTTP
// surface of the running image: the same requests the front sends.

export const baseUrl = (
  process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000"
).replace(/\/+$/, "");
export const fixtureUrl = (
  process.env.E2E_FIXTURE_URL ?? "http://127.0.0.1:8081"
).replace(/\/+$/, "");
export const password = process.env.E2E_PASSWORD || DEFAULT_PASSWORD;
/**
 * The only address (Host header) the image may use to reach Stalwart: the
 * internal one. Set E2E_EXPECTED_STALWART_HOST to match the stack's address.
 */
export const expectedStalwartHost =
  process.env.E2E_EXPECTED_STALWART_HOST ?? "stalwart-fixture:8080";

export type ActorKey = E2eAccount["key"];
export const account = (key: ActorKey): E2eAccount =>
  ACCOUNTS.find((a) => a.key === key)!;

const SESSION_FILE =
  process.env.E2E_SESSION_FILE ?? join(tmpdir(), "crm-e2e-sessions.json");

// The image runs with one trusted proxy hop (compose default), so the client
// address is the last X-Forwarded-For entry. Each call gets its own address:
// the per-address limits (failed credentials, logins) then stay about the
// behaviour under test, and a big matrix does not trip them.
let counter = Math.floor(Math.random() * 65536);
export const freshAddress = (): string => {
  counter = (counter + 1) % 65536;
  return `10.99.${counter >> 8}.${counter & 255}`;
};

export type Answer = {
  status: number;
  headers: Headers;
  text: string;
  json: <T = unknown>() => T;
};

export type CallOptions = {
  json?: unknown;
  headers?: Record<string, string>;
  /** Send no session cookie even if the actor has one. */
  anonymous?: boolean;
};

/** One caller of the API: a session cookie (or none) plus same-origin headers. */
export class Api {
  readonly #cookie: () => string | undefined;
  /** A fixed cookie, or a function read at each call. */
  constructor(cookie?: string | (() => string | undefined)) {
    this.#cookie = typeof cookie === "function" ? cookie : () => cookie;
  }

  get cookie(): string | undefined {
    return this.#cookie();
  }

  async call(
    method: string,
    path: string,
    options: CallOptions = {},
  ): Promise<Answer> {
    const headers: Record<string, string> = {
      "x-forwarded-for": freshAddress(),
      origin: baseUrl,
      "sec-fetch-site": "same-origin",
      ...options.headers,
    };
    const cookie = this.cookie;
    if (cookie && !options.anonymous) headers.cookie = cookie;
    if (options.json !== undefined)
      headers["content-type"] = "application/json";
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body:
        options.json === undefined ? undefined : JSON.stringify(options.json),
      redirect: "manual",
    });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      text,
      json: <T>() => JSON.parse(text) as T,
    };
  }

  get = (path: string, options?: CallOptions) =>
    this.call("GET", path, options);
  post = (path: string, json?: unknown, options?: CallOptions) =>
    this.call("POST", path, { ...options, json });
  patch = (path: string, json?: unknown, options?: CallOptions) =>
    this.call("PATCH", path, { ...options, json });
  delete = (path: string, options?: CallOptions) =>
    this.call("DELETE", path, options);
}

export const anonymous = new Api();

/** Sign in through the login route: the cookie it sets is the session. */
export async function login(who: E2eAccount, secret = password): Promise<Api> {
  const answer = await anonymous.post("/api/auth/login", {
    email: who.email,
    password: secret,
  });
  if (answer.status !== 200) {
    throw new Error(`login of ${who.key} answered ${answer.status}`);
  }
  const cookie = answer.headers.getSetCookie()[0]?.split(";")[0];
  if (!cookie) throw new Error(`login of ${who.key} set no cookie`);
  return new Api(cookie);
}

/** Cookies by account, written by the global setup (one sign-in per account). */
export function saveSessions(cookies: Record<ActorKey, string>): void {
  writeFileSync(SESSION_FILE, JSON.stringify(cookies), { mode: 0o600 });
}

export function sessionCookies(): Record<ActorKey, string> {
  return JSON.parse(readFileSync(SESSION_FILE, "utf8")) as Record<
    ActorKey,
    string
  >;
}

/**
 * The actors of a spec file: signed-in root, a and b. The cookie is read at
 * each call, so a spec that signs a user in again does not leave the others
 * with a dead session.
 */
export function actors(): Record<ActorKey, Api> {
  const of = (key: ActorKey) => new Api(() => sessionCookies()[key]);
  return { root: of("root"), a: of("a"), b: of("b"), c: of("c") };
}

// ---- fixture control -------------------------------------------------------

export async function fixtureGet<T>(path: string): Promise<T> {
  const response = await fetch(`${fixtureUrl}${path}`);
  if (!response.ok)
    throw new Error(`fixture ${path} answered ${response.status}`);
  return (await response.json()) as T;
}

type LoggedCall = { accounts: string[]; backend: string };

/**
 * Marks the fixture log; the returned counters give the Stalwart requests made
 * since the mark that name an account, or that went to the admin API. Unlike a
 * total count, traffic about other accounts (background sync, other sessions)
 * cannot change them.
 */
export async function markStalwartLog() {
  const read = async () =>
    (await fixtureGet<{ requests: LoggedCall[] }>("/__fixture/log")).requests;
  const mark = (await read()).length;
  const since = async () => (await read()).slice(mark);
  return {
    callsAbout: async (account: string) =>
      (await since()).filter((r) => r.accounts.includes(account)).length,
    /**
     * Requests since the mark that name no suite account and did not go to the
     * admin API: a leak that reaches Stalwart without naming a victim.
     */
    unattributedCalls: async () =>
      (await since()).filter(
        (r) => r.accounts.length === 0 && r.backend !== "admin",
      ).length,
    /** Requests since the mark that name the service account. */
    serviceCalls: async () =>
      (await since()).filter((r) => r.accounts.includes("acc-service")).length,
    adminCalls: async () =>
      (await since()).filter((r) => r.backend === "admin").length,
  };
}

export type FixtureState = {
  davInvitations: { to: string; uid: string; kind: "invite" | "cancel" }[];
  externalAttendees: { uid: string; email: string }[];
  /** iMIP REPLYs the calendar fixture recorded (INT-2). */
  sentReplies: { uid: string; from: string; to: string; status: string }[];
  mailSubmissions: number;
  /** JSON of the last message submitted, or "null". */
  lastSubmission: string;
};
export const fixtureState = () => fixtureGet<FixtureState>("/__fixture/state");

/** A name no earlier run can have used (the image keeps its database). */
export const unique = (label: string): string =>
  `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
