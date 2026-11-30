import { EgressBlockedError } from "../net/egress.ts";
import {
  JmapAuthError,
  JmapCannotCalculateChangesError,
  JmapHttpError,
  JmapMethodError,
  JmapNetworkError,
  JmapProtocolError,
  JmapSetError,
  JmapTimeoutError,
  JmapUncertainWriteError,
  mapSetErrorType,
  type SetFailure,
} from "./errors.ts";

export const JMAP_CORE = "urn:ietf:params:jmap:core";
export const JMAP_CONTACTS = "urn:ietf:params:jmap:contacts";
export const JMAP_MAIL = "urn:ietf:params:jmap:mail";
export const JMAP_CALENDARS = "urn:ietf:params:jmap:calendars";
export const JMAP_SUBMISSION = "urn:ietf:params:jmap:submission";

export type JsonObject = Record<string, unknown>;

/** A ContactCard: JSContact Card properties plus `id` and `addressBookIds` (RFC 9610). */
export type ContactCard = JsonObject & { id: string };

export type JmapLogger = {
  warn(fields: JsonObject, message: string): void;
};

export type JmapClientOptions = {
  /** Base URL of Stalwart, for example `https://mail.cosmohpi.com`. */
  baseUrl: string;
  /** Service token, sent as `Authorization: Bearer`. Never logged. */
  token: string;
  /** The egress-guarded fetch (`app.egressFetch`). Required: no raw fetch. */
  fetchImpl: typeof fetch;
  timeoutMs?: number;
  /** Retries after the first attempt, on 5xx and 429 only. */
  maxRetries?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Returns a number in [0, 1); replaceable in tests. */
  random?: () => number;
  logger?: JmapLogger;
  /**
   * Another JMAP profile than Contacts (the administration client). Defaults
   * keep the Contacts behavior: capabilities core and contacts, account taken
   * from the primary contacts account, session found through `.well-known`.
   */
  profile?: JmapProfile;
};

export type JmapProfile = {
  /** Capability URNs sent in `using`. */
  using: readonly string[];
  /** Capabilities the session must advertise (subset of `using` or empty). */
  required: readonly string[];
  /** Capability whose primary account is the default account; null for none. */
  accountCapability: string | null;
  /**
   * Fixed paths on the configured base URL. When set, the advertised `apiUrl`
   * is ignored: behind an internal address it names the public host.
   */
  paths?: { session: string; api: string };
};

const CONTACTS_PROFILE: JmapProfile = {
  using: [JMAP_CORE, JMAP_CONTACTS],
  required: [JMAP_CORE, JMAP_CONTACTS],
  accountCapability: JMAP_CONTACTS,
};

export type JmapSession = {
  apiUrl: string;
  accountId: string;
  state: string;
  capabilities: JsonObject;
  maxObjectsInGet: number;
};

export type QueryResult = {
  queryState: string;
  canCalculateChanges: boolean;
  position: number;
  ids: string[];
  total?: number;
};

export type GetResult<T> = { state: string; list: T[]; notFound: string[] };

export type SetRequest = {
  create?: Record<string, JsonObject>;
  /** Patch objects keyed by id (JMAP PatchObject: top-level or `a/b` paths). */
  update?: Record<string, JsonObject>;
  destroy?: string[];
  ifInState?: string;
};

export type SetResult = {
  oldState: string;
  newState: string;
  created: Record<string, JsonObject>;
  updated: Record<string, JsonObject | null>;
  destroyed: string[];
  notCreated: Record<string, SetFailure>;
  notUpdated: Record<string, SetFailure>;
  notDestroyed: Record<string, SetFailure>;
};

export type ChangesResult = {
  oldState: string;
  newState: string;
  hasMoreChanges: boolean;
  created: string[];
  updated: string[];
  destroyed: string[];
};

export type AddressBook = JsonObject & { id: string };

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_GET_CHUNK = 500;
const MAX_PAGES = 10_000;
const MAX_RETRY_AFTER_MS = 30_000;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asString = (value: unknown, what: string): string => {
  if (typeof value !== "string") {
    throw new JmapProtocolError(`Invalid JMAP answer: ${what} is not a string`);
  }
  return value;
};

const asStringList = (value: unknown, what: string): string[] => {
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    throw new JmapProtocolError(
      `Invalid JMAP answer: ${what} is not a string list`,
    );
  }
  return value as string[];
};

export function parseSetFailures(value: unknown): Record<string, SetFailure> {
  const out: Record<string, SetFailure> = {};
  if (!isObject(value)) return out;
  for (const [id, raw] of Object.entries(value)) {
    const err = isObject(raw) ? raw : {};
    const type = typeof err.type === "string" ? err.type : "unknown";
    out[id] = {
      id,
      type,
      kind: mapSetErrorType(type),
      description:
        typeof err.description === "string" ? err.description : undefined,
      properties: Array.isArray(err.properties)
        ? err.properties.filter((p): p is string => typeof p === "string")
        : undefined,
    };
  }
  return out;
}

/** Throw a `JmapSetError` if the answer holds any failure. */
export function throwOnSetFailures(result: SetResult): SetResult {
  const failures = [
    ...Object.values(result.notCreated),
    ...Object.values(result.notUpdated),
    ...Object.values(result.notDestroyed),
  ];
  if (failures.length > 0) throw new JmapSetError(failures);
  return result;
}

/**
 * JMAP Contacts client for Stalwart 1.2.1 (RFC 8620 core, RFC 9610 contacts).
 * Read and write calls are separate methods; every request goes through the
 * egress-guarded fetch given at construction.
 */
export class JmapClient {
  readonly #baseUrl: URL;
  readonly #token: string;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;
  readonly #maxRetries: number;
  readonly #backoffBaseMs: number;
  readonly #backoffMaxMs: number;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #random: () => number;
  readonly #logger?: JmapLogger;
  readonly #profile: JmapProfile;
  #session?: Promise<JmapSession>;

  constructor(options: JmapClientOptions) {
    if (options.token.length === 0) {
      throw new JmapProtocolError("A non-empty service token is required");
    }
    this.#baseUrl = new URL(options.baseUrl);
    this.#token = options.token;
    this.#fetch = options.fetchImpl;
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#maxRetries = options.maxRetries ?? 3;
    this.#backoffBaseMs = options.backoffBaseMs ?? 200;
    this.#backoffMaxMs = options.backoffMaxMs ?? 5_000;
    this.#sleep =
      options.sleep ??
      ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.#random = options.random ?? Math.random;
    this.#logger = options.logger;
    this.#profile = options.profile ?? CONTACTS_PROFILE;
  }

  // ---- transport ---------------------------------------------------------

  #backoffMs(attempt: number, retryAfter: string | null): number {
    const exponential = Math.min(
      this.#backoffMaxMs,
      this.#backoffBaseMs * 2 ** attempt,
    );
    const jittered = exponential * (0.5 + this.#random() / 2);
    const seconds = retryAfter === null ? NaN : Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.max(jittered, Math.min(seconds * 1000, MAX_RETRY_AFTER_MS));
    }
    return jittered;
  }

  async #fetchJson(
    url: string,
    init: RequestInit,
    retryServerErrors = true,
  ): Promise<JsonObject> {
    for (let attempt = 0; ; attempt++) {
      let status: number;
      let retryAfter: string | null;
      let payload: unknown;
      try {
        const response = await this.#fetch(url, {
          ...init,
          headers: {
            ...(init.headers as Record<string, string>),
            authorization: `Bearer ${this.#token}`,
            accept: "application/json",
          },
          signal: AbortSignal.timeout(this.#timeoutMs),
        });
        status = response.status;
        retryAfter = response.headers.get("retry-after");
        if (status >= 500 && !retryServerErrors) {
          await response.body?.cancel();
          throw new JmapUncertainWriteError(status);
        }
        const retryable = status >= 500 || status === 429;
        if (status === 401 || status === 403) throw new JmapAuthError(status);
        if (!response.ok && retryable && attempt < this.#maxRetries) {
          await response.body?.cancel();
          payload = undefined;
        } else if (!response.ok) {
          await response.body?.cancel();
          throw new JmapHttpError(status);
        } else {
          payload = await response.json().catch(() => {
            throw new JmapProtocolError("Stalwart answered invalid JSON");
          });
        }
      } catch (error) {
        throw this.#mapTransportError(error);
      }
      if (payload !== undefined) {
        if (!isObject(payload)) {
          throw new JmapProtocolError("Invalid JMAP answer: not an object");
        }
        return payload;
      }
      const delay = this.#backoffMs(attempt, retryAfter);
      this.#logger?.warn(
        { status, attempt: attempt + 1, delayMs: Math.round(delay) },
        "JMAP request failed, retrying",
      );
      await this.#sleep(delay);
    }
  }

  #mapTransportError(error: unknown): unknown {
    if (
      error instanceof JmapAuthError ||
      error instanceof JmapHttpError ||
      error instanceof JmapProtocolError ||
      error instanceof EgressBlockedError
    ) {
      return error;
    }
    if (error instanceof Error && error.name === "TimeoutError") {
      return new JmapTimeoutError(this.#timeoutMs);
    }
    // Only the error class is kept: the message could echo request details.
    return new JmapNetworkError(
      error instanceof Error ? error.name : "unknown error",
    );
  }

  // ---- session -----------------------------------------------------------

  /** Discover the session (cached; dropped when the server reports a new session state). */
  getSession(): Promise<JmapSession> {
    this.#session ??= this.#loadSession().catch((error) => {
      this.#session = undefined;
      throw error;
    });
    return this.#session;
  }

  async #loadSession(): Promise<JmapSession> {
    const base = this.#baseUrl.origin;
    const paths = this.#profile.paths;
    let raw: JsonObject;
    if (paths) {
      raw = await this.#fetchJson(`${base}${paths.session}`, { method: "GET" });
    } else {
      try {
        raw = await this.#fetchJson(`${base}/.well-known/jmap`, {
          method: "GET",
        });
      } catch (error) {
        if (!(error instanceof JmapHttpError) || error.status !== 404)
          throw error;
        raw = await this.#fetchJson(`${base}/jmap/session`, { method: "GET" });
      }
    }
    const apiUrl = paths
      ? new URL(`${base}${paths.api}`)
      : new URL(asString(raw.apiUrl, "apiUrl"));
    // The token is only ever sent to the configured host, over its scheme.
    if (
      apiUrl.host !== this.#baseUrl.host ||
      apiUrl.protocol !== this.#baseUrl.protocol
    ) {
      throw new JmapProtocolError(
        `Session apiUrl points to another origin (${apiUrl.origin})`,
      );
    }
    const capabilities = isObject(raw.capabilities) ? raw.capabilities : {};
    for (const capability of this.#profile.required) {
      if (!(capability in capabilities)) {
        throw new JmapProtocolError(`Stalwart lacks capability ${capability}`);
      }
    }
    const primary = isObject(raw.primaryAccounts) ? raw.primaryAccounts : {};
    const core = capabilities[JMAP_CORE];
    const maxGet =
      isObject(core) &&
      typeof core.maxObjectsInGet === "number" &&
      core.maxObjectsInGet > 0
        ? core.maxObjectsInGet
        : DEFAULT_GET_CHUNK;
    return {
      apiUrl: apiUrl.toString(),
      accountId:
        this.#profile.accountCapability === null
          ? ""
          : asString(
              primary[this.#profile.accountCapability],
              `primaryAccounts ${this.#profile.accountCapability}`,
            ),
      state: typeof raw.state === "string" ? raw.state : "",
      capabilities,
      maxObjectsInGet: maxGet,
    };
  }

  /** Call one JMAP method on the default account and return its arguments, or throw its method error. */
  async invoke(
    method: string,
    args: JsonObject,
    options: { retryServerErrors?: boolean } = {},
  ): Promise<JsonObject> {
    const session = await this.getSession();
    return this.call(
      method,
      { accountId: session.accountId, ...args },
      options,
    );
  }

  /** Call one JMAP method with exactly the given arguments (no account added). */
  async call(
    method: string,
    args: JsonObject,
    options: {
      retryServerErrors?: boolean;
      /** Capabilities added to the profile's `using` for this call only. */
      using?: readonly string[];
    } = {},
  ): Promise<JsonObject> {
    const session = await this.getSession();
    const answer = await this.#fetchJson(
      session.apiUrl,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          using: [...this.#profile.using, ...(options.using ?? [])],
          methodCalls: [[method, args, "c0"]],
        }),
      },
      options.retryServerErrors,
    );
    if (
      typeof answer.sessionState === "string" &&
      answer.sessionState !== session.state
    ) {
      this.#session = undefined;
    }
    const responses = answer.methodResponses;
    const first = Array.isArray(responses) ? responses[0] : undefined;
    if (!Array.isArray(first) || first[2] !== "c0" || !isObject(first[1])) {
      throw new JmapProtocolError("Invalid JMAP answer: methodResponses");
    }
    const [name, result] = first as [string, JsonObject];
    if (name === "error") {
      const type = typeof result.type === "string" ? result.type : "serverFail";
      const description =
        typeof result.description === "string" ? result.description : undefined;
      throw new JmapMethodError(type, description);
    }
    if (name !== method) {
      throw new JmapProtocolError(
        `Invalid JMAP answer: expected ${method}, got ${name}`,
      );
    }
    return result;
  }

  /**
   * GET a path of the configured host (a blob download) and return the bytes.
   * The bearer token goes only to the configured origin; 401 and 403 are
   * JmapAuthError, any other failure a JmapHttpError. Never retried.
   */
  async download(
    path: string,
    maxBytes: number,
  ): Promise<{ bytes: Uint8Array; contentType: string }> {
    try {
      const response = await this.#fetch(`${this.#baseUrl.origin}${path}`, {
        method: "GET",
        headers: { authorization: `Bearer ${this.#token}` },
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
      if (response.status === 401 || response.status === 403) {
        await response.body?.cancel();
        throw new JmapAuthError(response.status);
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new JmapHttpError(response.status);
      }
      const length = Number(response.headers.get("content-length"));
      if (Number.isFinite(length) && length > maxBytes) {
        await response.body?.cancel();
        throw new JmapProtocolError("Blob is larger than the allowed size");
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > maxBytes) {
        throw new JmapProtocolError("Blob is larger than the allowed size");
      }
      return {
        bytes,
        contentType:
          response.headers.get("content-type") ?? "application/octet-stream",
      };
    } catch (error) {
      throw this.#mapTransportError(error);
    }
  }

  /**
   * POST bytes to an upload path of the configured host (a blob upload) and
   * return the blob the server created. The bearer token goes only to the
   * configured origin. Never retried: a retry could store the blob twice.
   */
  async upload(
    path: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<{ blobId: string; type: string; size: number }> {
    try {
      const response = await this.#fetch(`${this.#baseUrl.origin}${path}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.#token}`,
          "content-type": contentType,
          accept: "application/json",
        },
        body: bytes as unknown as ArrayBuffer,
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
      if (response.status === 401 || response.status === 403) {
        await response.body?.cancel();
        throw new JmapAuthError(response.status);
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new JmapHttpError(response.status);
      }
      const answer: unknown = await response.json().catch(() => {
        throw new JmapProtocolError("Stalwart answered invalid JSON");
      });
      if (
        !isObject(answer) ||
        typeof answer.blobId !== "string" ||
        answer.blobId === ""
      ) {
        throw new JmapProtocolError("Invalid upload answer: no blobId");
      }
      return {
        blobId: answer.blobId,
        type: typeof answer.type === "string" ? answer.type : contentType,
        size: typeof answer.size === "number" ? answer.size : bytes.byteLength,
      };
    } catch (error) {
      throw this.#mapTransportError(error);
    }
  }

  // ---- ContactCard/query -------------------------------------------------

  async queryContacts(
    options: {
      filter?: JsonObject;
      sort?: JsonObject[];
      position?: number;
      limit?: number;
    } = {},
  ): Promise<QueryResult> {
    const r = await this.invoke("ContactCard/query", {
      ...options,
      calculateTotal: true,
    });
    return {
      queryState: asString(r.queryState, "queryState"),
      canCalculateChanges: r.canCalculateChanges === true,
      position: typeof r.position === "number" ? r.position : 0,
      ids: asStringList(r.ids, "ids"),
      total: typeof r.total === "number" ? r.total : undefined,
    };
  }

  /**
   * Page through a query until every id is read. If the query state moves
   * between pages (a write happened), start again so the list is consistent.
   */
  async queryAllContactIds(
    options: {
      filter?: JsonObject;
      sort?: JsonObject[];
      pageSize?: number;
    } = {},
  ): Promise<{ ids: string[]; queryState: string; total: number }> {
    const limit = options.pageSize ?? 100;
    for (let restart = 0; restart < 3; restart++) {
      const ids: string[] = [];
      let queryState: string | undefined;
      let moved = false;
      for (let page = 0; page < MAX_PAGES; page++) {
        const r = await this.queryContacts({
          filter: options.filter,
          sort: options.sort,
          position: ids.length,
          limit,
        });
        if (queryState !== undefined && r.queryState !== queryState) {
          moved = true;
          break;
        }
        queryState = r.queryState;
        ids.push(...r.ids);
        if (
          r.ids.length === 0 ||
          (r.total !== undefined && ids.length >= r.total)
        ) {
          return { ids, queryState, total: r.total ?? ids.length };
        }
      }
      if (!moved)
        throw new JmapProtocolError("Query did not end after too many pages");
    }
    throw new JmapProtocolError("Contact list kept changing during pagination");
  }

  // ---- ContactCard/get ---------------------------------------------------

  /** Read cards by id, in chunks that respect the server's `maxObjectsInGet`. */
  async getContacts(
    ids: readonly string[],
    options: { properties?: string[] } = {},
  ): Promise<GetResult<ContactCard>> {
    const { maxObjectsInGet } = await this.getSession();
    let state: string | undefined;
    const list: ContactCard[] = [];
    const notFound: string[] = [];
    for (let i = 0; i < ids.length; i += maxObjectsInGet) {
      const chunk = this.#parseGet(
        await this.invoke("ContactCard/get", {
          ids: ids.slice(i, i + maxObjectsInGet),
          properties: options.properties,
        }),
      );
      // The oldest state is the safe starting point for a later `/changes`.
      state ??= chunk.state;
      list.push(...chunk.list);
      notFound.push(...chunk.notFound);
    }
    return { state: state ?? "", list, notFound };
  }

  #parseGet(r: JsonObject): GetResult<ContactCard> {
    const list = Array.isArray(r.list) ? r.list : [];
    for (const item of list) {
      if (!isObject(item) || typeof item.id !== "string") {
        throw new JmapProtocolError("Invalid JMAP answer: object without id");
      }
    }
    return {
      state: asString(r.state, "state"),
      list: list as ContactCard[],
      notFound:
        r.notFound === undefined ? [] : asStringList(r.notFound, "notFound"),
    };
  }

  // ---- ContactCard/set ---------------------------------------------------

  /** Create, update or destroy cards. Per-object failures are returned, not thrown. */
  async setContacts(request: SetRequest): Promise<SetResult> {
    // A create is never retried after a 5xx: it may already have been applied.
    const creates = Object.keys(request.create ?? {}).length > 0;
    const r = await this.invoke(
      "ContactCard/set",
      { ...request },
      { retryServerErrors: !creates },
    );
    const updated: Record<string, JsonObject | null> = {};
    if (isObject(r.updated)) {
      for (const [id, value] of Object.entries(r.updated)) {
        updated[id] = isObject(value) ? value : null;
      }
    }
    return {
      oldState: typeof r.oldState === "string" ? r.oldState : "",
      newState: asString(r.newState, "newState"),
      created: isObject(r.created)
        ? (r.created as Record<string, JsonObject>)
        : {},
      updated,
      destroyed:
        r.destroyed === undefined ? [] : asStringList(r.destroyed, "destroyed"),
      notCreated: parseSetFailures(r.notCreated),
      notUpdated: parseSetFailures(r.notUpdated),
      notDestroyed: parseSetFailures(r.notDestroyed),
    };
  }

  // ---- ContactCard/changes -----------------------------------------------

  /**
   * One `/changes` call. `hasMoreChanges` means call again from `newState`.
   * Throws `JmapCannotCalculateChangesError` when the state is too old.
   */
  async contactChanges(
    sinceState: string,
    options: { maxChanges?: number } = {},
  ): Promise<ChangesResult> {
    let r: JsonObject;
    try {
      r = await this.invoke("ContactCard/changes", { sinceState, ...options });
    } catch (error) {
      if (
        error instanceof JmapMethodError &&
        error.type === "cannotCalculateChanges"
      ) {
        throw new JmapCannotCalculateChangesError(error.description);
      }
      throw error;
    }
    return {
      oldState: asString(r.oldState, "oldState"),
      newState: asString(r.newState, "newState"),
      hasMoreChanges: r.hasMoreChanges === true,
      created: asStringList(r.created ?? [], "created"),
      updated: asStringList(r.updated ?? [], "updated"),
      destroyed: asStringList(r.destroyed ?? [], "destroyed"),
    };
  }

  /** Follow `hasMoreChanges` to the end and return the merged net change. */
  async collectContactChanges(
    sinceState: string,
    options: { maxChanges?: number } = {},
  ): Promise<ChangesResult> {
    const created = new Set<string>();
    const updated = new Set<string>();
    const destroyed = new Set<string>();
    let state = sinceState;
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await this.contactChanges(state, options);
      for (const id of r.created) created.add(id);
      for (const id of r.updated) if (!created.has(id)) updated.add(id);
      for (const id of r.destroyed) {
        // Created then destroyed inside the window: nothing to report.
        if (created.delete(id)) continue;
        updated.delete(id);
        destroyed.add(id);
      }
      state = r.newState;
      if (!r.hasMoreChanges) {
        return {
          oldState: sinceState,
          newState: state,
          hasMoreChanges: false,
          created: [...created],
          updated: [...updated],
          destroyed: [...destroyed],
        };
      }
    }
    throw new JmapProtocolError("Changes did not end after too many pages");
  }

  // ---- AddressBook/get ---------------------------------------------------

  /** Read address books (all of them when `ids` is null). */
  async getAddressBooks(
    ids: readonly string[] | null = null,
  ): Promise<GetResult<AddressBook>> {
    const r = await this.invoke("AddressBook/get", { ids });
    return this.#parseGet(r) as GetResult<AddressBook>;
  }
}

/** Build the client from server config and the egress-guarded fetch. */
export function createStalwartClient(options: {
  config: { stalwartUrl: string; stalwartServiceToken?: string };
  fetchImpl: typeof fetch;
  logger?: JmapLogger;
}): JmapClient {
  const token = options.config.stalwartServiceToken;
  if (!token) {
    throw new JmapProtocolError("STALWART_SERVICE_TOKEN is not configured");
  }
  return new JmapClient({
    baseUrl: options.config.stalwartUrl,
    token,
    fetchImpl: options.fetchImpl,
    logger: options.logger,
  });
}
