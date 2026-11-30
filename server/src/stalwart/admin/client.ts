// Transport for the Stalwart administration API (`x:*` objects over JMAP,
// Stalwart 1.2.1). It reuses the C1 transport (`../client.ts`: timeouts,
// retries on 5xx and 429, typed errors, egress-guarded fetch) with an
// administration profile, and adds three rules:
//
// - a 401 is never retried and stops every later call (see
//   StalwartAdminKeyRefusedError): Stalwart bans an address after 100 failed
//   authentications in 24 h, administration calls included;
// - the internal URL must be an internal host (see ./internal-host.ts);
// - the key is read from its box here and nowhere else.

import { createEgressFetch } from "../../net/egress.ts";
import {
  JMAP_CALENDARS,
  JMAP_CONTACTS,
  JMAP_MAIL,
  JMAP_SUBMISSION,
  JmapClient,
  parseSetFailures,
  throwOnSetFailures,
  type GetResult,
  type JmapLogger,
  type QueryResult,
  type SetResult,
} from "../client.ts";
import {
  JmapAuthError,
  JmapHttpError,
  JmapNetworkError,
  JmapProtocolError,
  JmapTimeoutError,
} from "../errors.ts";
import { EgressBlockedError } from "../../net/egress.ts";
import {
  StalwartAdminConfigError,
  StalwartAdminKeyRefusedError,
} from "./errors.ts";
import type {
  AdminObjectInputs,
  AdminObjectName,
  AdminObjects,
} from "./generated/types.ts";
import { internalUrlProblem } from "./internal-host.ts";
import { unwrapAdminKey, type AdminKey } from "./key.ts";

export const STALWART_CAPABILITY = "urn:stalwart:jmap";
const JMAP_VACATION = "urn:ietf:params:jmap:vacationresponse";
const JMAP_SIEVE = "urn:ietf:params:jmap:sieve";
const JMAP_CORE = "urn:ietf:params:jmap:core";

type Json = Record<string, unknown>;

/** JMAP PatchObject: top-level properties or `a/b` paths mapped to new values. */
export type AdminPatch = Record<string, unknown>;

/** One CalDAV request on a calendar path (`/dav/cal/...`), never retried. */
export type DavRequest = {
  method: "PROPFIND" | "PUT" | "GET" | "DELETE";
  /** Absolute path under `/dav/cal/`. */
  path: string;
  headers?: Record<string, string>;
  body?: string;
};
export type DavResponse = {
  status: number;
  text: string;
  etag: string | null;
};

const DAV_BASE = "/dav/cal/";
const DAV_TEXT_MAX = 1024 * 1024;

/**
 * A raw CalDAV path the transport must never send: an encoded dot, slash or
 * backslash (`%2e`, `%2f`, `%5c`, any case), a literal `..`, a double slash,
 * a space or a query or fragment mark. `new URL` would decode some of these
 * into a climb (`/dav/cal/%2e%2e/x` becomes `/dav/x`).
 */
export const isUnsafeDavPath = (path: string): boolean =>
  /%2e|%2f|%5c/i.test(path) ||
  path.includes("..") ||
  path.includes("//") ||
  /[\s?#\\]/.test(path);

/** Read at most `max` bytes of the body, then stop the stream. */
async function readCapped(response: Response, max: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  const bytes = Buffer.concat(chunks).subarray(0, max);
  return bytes.toString("utf8");
}

export type AdminSettings = {
  internalUrl: string;
  key: AdminKey;
  allowedPublicHosts: readonly string[];
};

export type AdminTransportOptions = {
  settings: AdminSettings;
  /** Underlying fetch, replaceable in tests. Wrapped by the egress guard. */
  fetchImpl?: typeof fetch;
  logger?: JmapLogger;
  timeoutMs?: number;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
};

export type AdminTransport = {
  get<K extends AdminObjectName>(
    name: K,
    ids: readonly string[] | null,
    options?: { accountId?: string },
  ): Promise<GetResult<AdminObjects[K]>>;
  get<K extends AdminObjectName>(
    name: K,
    ids: readonly string[] | null,
    options: { accountId?: string; properties: string[] },
  ): Promise<GetResult<Partial<AdminObjects[K]> & { id: string }>>;
  query(
    name: AdminObjectName,
    options?: {
      accountId?: string;
      filter?: Json;
      sort?: Json[];
      position?: number;
      limit?: number;
    },
  ): Promise<QueryResult>;
  /**
   * One JMAP method of the Contacts capability (address books and cards, with
   * an explicit `accountId` in `args`). The raw answer is returned: the caller
   * reads `created`, `notCreated` and the like. A create is never retried.
   */
  contacts(method: string, args: Json): Promise<Json>;
  /**
   * One JMAP method of the Mail capability (`Mailbox/*`, `Email/*`), with an
   * explicit `accountId` in `args`. The raw answer is returned. A create is
   * never retried.
   */
  mail(method: string, args: Json): Promise<Json>;
  /**
   * One JMAP method of the Submission capability (`Identity/*`,
   * `EmailSubmission/*`), with an explicit `accountId` in `args`. A create is
   * never retried: a repeat could send the message twice.
   */
  submission(method: string, args: Json): Promise<Json>;
  /**
   * One JMAP method of the account settings capabilities (`VacationResponse/*`,
   * RFC 8621, and `SieveScript/*`, RFC 9661), with an explicit `accountId` in
   * `args`. A create is never retried.
   */
  settings(method: string, args: Json): Promise<Json>;
  /** Upload a blob to one account (`/jmap/upload/<account>/`). Never retried. */
  uploadBlob(
    accountId: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<{ blobId: string; type: string; size: number }>;
  /** Download a blob of one account (`/jmap/download/...`), at most `maxBytes`. */
  downloadBlob(
    accountId: string,
    blobId: string,
    maxBytes: number,
  ): Promise<{ bytes: Uint8Array; contentType: string }>;
  /**
   * One JMAP method of the Calendars capability (calendars and events, with an
   * explicit `accountId` in `args`). Same contract as `contacts`.
   */
  calendars(method: string, args: Json): Promise<Json>;
  /**
   * One CalDAV request on the internal Stalwart URL with the administration
   * key as Bearer (spike V1, B(b)). Only paths under `/dav/cal/` are accepted.
   * A 401 or 403 stops every later call like any administration call; any
   * other status is returned for the caller to read (a 404 is data here).
   */
  dav(request: DavRequest): Promise<DavResponse>;
  /** Failures in the answer throw `JmapSetError`. A create is never retried. */
  set<K extends AdminObjectName>(
    name: K,
    request: {
      accountId?: string;
      create?: Record<string, AdminObjectInputs[K]>;
      update?: Record<string, AdminPatch>;
      destroy?: string[];
    },
  ): Promise<SetResult>;
};

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stringList = (value: unknown, what: string): string[] => {
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    throw new JmapProtocolError(
      `Invalid JMAP answer: ${what} is not a string list`,
    );
  }
  return value as string[];
};

/** Build the transport. Throws StalwartAdminConfigError for a refused URL. */
export function createAdminTransport(
  options: AdminTransportOptions,
): AdminTransport {
  const { internalUrl, key, allowedPublicHosts } = options.settings;
  const problem = internalUrlProblem(internalUrl, allowedPublicHosts);
  if (problem) {
    throw new StalwartAdminConfigError(`STALWART_INTERNAL_URL ${problem}`);
  }
  const host = new URL(internalUrl).hostname;
  const egressFetch = createEgressFetch({
    allowedHosts: [host],
    fetchImpl: options.fetchImpl,
  });
  const client = new JmapClient({
    baseUrl: internalUrl,
    token: unwrapAdminKey(key),
    // The only host this client may reach, whatever the app-wide allow-list.
    fetchImpl: egressFetch,
    logger: options.logger,
    timeoutMs: options.timeoutMs,
    maxRetries: options.maxRetries,
    sleep: options.sleep,
    profile: {
      using: [JMAP_CORE, STALWART_CAPABILITY],
      required: [JMAP_CORE],
      accountCapability: null,
      paths: { session: "/jmap/session", api: "/jmap" },
    },
  });

  let refused = false;
  const guarded = async <T>(run: () => Promise<T>): Promise<T> => {
    if (refused) throw new StalwartAdminKeyRefusedError();
    try {
      return await run();
    } catch (error) {
      if (error instanceof JmapAuthError && error.status === 401) {
        refused = true;
        options.logger?.warn(
          { status: 401 },
          "Stalwart refused the administration key; administration calls stopped",
        );
      }
      throw error;
    }
  };

  const withAccount = (args: Json, accountId?: string): Json =>
    accountId === undefined ? args : { accountId, ...args };

  const parseGet = (r: Json): GetResult<never> => {
    const list = Array.isArray(r.list) ? r.list : [];
    for (const item of list) {
      if (!isObject(item) || typeof item.id !== "string") {
        throw new JmapProtocolError("Invalid JMAP answer: object without id");
      }
    }
    return {
      state: typeof r.state === "string" ? r.state : "",
      list: list as never[],
      notFound:
        r.notFound === undefined ? [] : stringList(r.notFound, "notFound"),
    };
  };

  const timeoutMs = options.timeoutMs ?? 15_000;
  const dav = (request: DavRequest): Promise<DavResponse> =>
    guarded(async () => {
      const { path } = request;
      if (!path.startsWith(DAV_BASE) || isUnsafeDavPath(path)) {
        throw new JmapProtocolError("Refused CalDAV path");
      }
      const target = new URL(path, internalUrl);
      if (
        target.origin !== new URL(internalUrl).origin ||
        !target.pathname.startsWith(DAV_BASE) ||
        target.pathname !== path
      ) {
        throw new JmapProtocolError("Refused CalDAV path");
      }
      try {
        const response = await egressFetch(target, {
          method: request.method,
          headers: {
            ...request.headers,
            authorization: `Bearer ${unwrapAdminKey(key)}`,
          },
          body: request.body,
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status === 401 || response.status === 403) {
          await response.body?.cancel();
          throw new JmapAuthError(response.status);
        }
        const declared = Number(response.headers.get("content-length"));
        if (declared > DAV_TEXT_MAX) {
          await response.body?.cancel();
          throw new JmapProtocolError("CalDAV answer too large");
        }
        const text = await readCapped(response, DAV_TEXT_MAX);
        if (response.status >= 500) throw new JmapHttpError(response.status);
        return {
          status: response.status,
          text,
          etag: response.headers.get("etag"),
        };
      } catch (error) {
        if (
          error instanceof JmapAuthError ||
          error instanceof JmapHttpError ||
          error instanceof JmapProtocolError ||
          error instanceof EgressBlockedError
        ) {
          throw error;
        }
        if (error instanceof Error && error.name === "TimeoutError") {
          throw new JmapTimeoutError(timeoutMs);
        }
        throw new JmapNetworkError(
          error instanceof Error ? error.name : "unknown error",
        );
      }
    });

  return {
    dav,
    contacts: (method, args) =>
      guarded(() =>
        client.call(method, args, {
          using: [JMAP_CONTACTS],
          retryServerErrors:
            Object.keys((args.create as Json) ?? {}).length === 0,
        }),
      ),

    mail: (method, args) =>
      guarded(() =>
        client.call(method, args, {
          using: [JMAP_MAIL],
          retryServerErrors:
            Object.keys((args.create as Json) ?? {}).length === 0,
        }),
      ),

    submission: (method, args) =>
      guarded(() =>
        client.call(method, args, {
          using: [JMAP_MAIL, JMAP_SUBMISSION],
          retryServerErrors:
            Object.keys((args.create as Json) ?? {}).length === 0,
        }),
      ),

    settings: (method, args) =>
      guarded(() =>
        client.call(method, args, {
          using: [JMAP_MAIL, JMAP_VACATION, JMAP_SIEVE],
          retryServerErrors:
            Object.keys((args.create as Json) ?? {}).length === 0,
        }),
      ),

    uploadBlob: (accountId, bytes, contentType) =>
      guarded(() =>
        client.upload(
          `/jmap/upload/${encodeURIComponent(accountId)}/`,
          bytes,
          contentType,
        ),
      ),

    calendars: (method, args) =>
      guarded(() =>
        client.call(method, args, {
          using: [JMAP_CALENDARS],
          retryServerErrors:
            Object.keys((args.create as Json) ?? {}).length === 0,
        }),
      ),

    downloadBlob: (accountId, blobId, maxBytes) =>
      guarded(() =>
        client.download(
          `/jmap/download/${encodeURIComponent(accountId)}/${encodeURIComponent(blobId)}/blob`,
          maxBytes,
        ),
      ),

    get: ((
      name: AdminObjectName,
      ids: readonly string[] | null,
      opts: { accountId?: string; properties?: string[] } = {},
    ) =>
      guarded(async () =>
        parseGet(
          await client.call(
            `${name}/get`,
            withAccount({ ids, properties: opts.properties }, opts.accountId),
          ),
        ),
      )) as AdminTransport["get"],

    query: (name, opts = {}) =>
      guarded(async () => {
        const { accountId, ...rest } = opts;
        const r = await client.call(
          `${name}/query`,
          withAccount({ ...rest, calculateTotal: true }, accountId),
        );
        return {
          queryState: typeof r.queryState === "string" ? r.queryState : "",
          canCalculateChanges: r.canCalculateChanges === true,
          position: typeof r.position === "number" ? r.position : 0,
          ids: stringList(r.ids, "ids"),
          total: typeof r.total === "number" ? r.total : undefined,
        };
      }),

    set: (name, request) =>
      guarded(async () => {
        const { accountId, ...rest } = request;
        const creates = Object.keys(rest.create ?? {}).length > 0;
        const r = await client.call(
          `${name}/set`,
          withAccount({ ...rest }, accountId),
          // A create answered by a 5xx may have been applied: never retried.
          { retryServerErrors: !creates },
        );
        const updated: Record<string, Json | null> = {};
        if (isObject(r.updated)) {
          for (const [id, value] of Object.entries(r.updated)) {
            updated[id] = isObject(value) ? value : null;
          }
        }
        return throwOnSetFailures({
          oldState: typeof r.oldState === "string" ? r.oldState : "",
          newState: typeof r.newState === "string" ? r.newState : "",
          created: isObject(r.created)
            ? (r.created as SetResult["created"])
            : {},
          updated,
          destroyed:
            r.destroyed === undefined
              ? []
              : stringList(r.destroyed, "destroyed"),
          notCreated: parseSetFailures(r.notCreated),
          notUpdated: parseSetFailures(r.notUpdated),
          notDestroyed: parseSetFailures(r.notDestroyed),
        });
      }),
  };
}
