// Error envelope of the administration client. Typed errors come from the C1
// transport (`../errors.ts`); this file adds the configuration ones and turns
// any error into a small JSON-safe object. Nothing here ever holds a header,
// a request body or the administration key.

import { EgressBlockedError } from "../../net/egress.ts";
import {
  JmapAuthError,
  JmapError,
  JmapHttpError,
  JmapMethodError,
  JmapNetworkError,
  JmapProtocolError,
  JmapSetError,
  JmapTimeoutError,
  type SetFailure,
} from "../errors.ts";

export {
  JmapAuthError,
  JmapHttpError,
  JmapMethodError,
  JmapNetworkError,
  JmapProtocolError,
  JmapSetError,
  JmapTimeoutError,
  EgressBlockedError,
};

/** The administration client is not configured (no internal URL or key). */
export class StalwartAdminNotConfiguredError extends JmapError {
  constructor() {
    super("The Stalwart administration client is not configured");
  }
}

/** The configured internal URL is refused (for example a public host name). */
export class StalwartAdminConfigError extends JmapError {}

/**
 * Stalwart answered 401 once: the key is wrong, expired or revoked. Every
 * later call fails here without touching the network, because Stalwart bans
 * the server's address after 100 failed authentications in 24 hours and that
 * ban also stops mail, calendar and contacts for everybody. Cleared by a
 * restart with a new key.
 */
export class StalwartAdminKeyRefusedError extends JmapError {
  constructor() {
    super(
      "Stalwart refused the administration key; calls are stopped until the server restarts with a valid key",
    );
  }
}

export type AdminErrorCode =
  | "not_configured"
  | "config"
  | "key_refused"
  | "forbidden"
  | "timeout"
  | "unreachable"
  | "blocked"
  | "http"
  | "protocol"
  | "method"
  | "set_rejected"
  | "unknown";

export type AdminErrorEnvelope = {
  error: {
    code: AdminErrorCode;
    /** Safe to show to an operator; never contains headers, bodies or keys. */
    message: string;
    /** HTTP status the CRM should answer with. */
    httpStatus: number;
    /** JMAP method error or set error type, when there is one. */
    type?: string;
    failures?: Pick<SetFailure, "id" | "type" | "kind" | "properties">[];
  };
};

/** What HTTP clients see when Stalwart refuses the administration key. */
const KEY_REFUSED_MESSAGE = "Mail server unavailable";

const MAX_MESSAGE = 300;
const clip = (text: string): string =>
  text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE)}...` : text;

const envelope = (
  code: AdminErrorCode,
  httpStatus: number,
  message: string,
  extra: Partial<AdminErrorEnvelope["error"]> = {},
): AdminErrorEnvelope => ({
  error: { code, message: clip(message), httpStatus, ...extra },
});

/** Map any thrown value to the envelope. Unknown errors get a generic message. */
export function toAdminErrorEnvelope(error: unknown): AdminErrorEnvelope {
  if (error instanceof StalwartAdminNotConfiguredError) {
    return envelope("not_configured", 503, error.message);
  }
  if (error instanceof StalwartAdminConfigError) {
    return envelope("config", 503, error.message);
  }
  if (error instanceof StalwartAdminKeyRefusedError) {
    // Detail stays in the logs (client.ts); the HTTP answer is generic.
    return envelope("key_refused", 503, KEY_REFUSED_MESSAGE);
  }
  if (error instanceof JmapAuthError) {
    return envelope(
      error.status === 401 ? "key_refused" : "forbidden",
      503,
      KEY_REFUSED_MESSAGE,
    );
  }
  if (error instanceof JmapTimeoutError) {
    return envelope("timeout", 504, error.message);
  }
  if (error instanceof JmapNetworkError) {
    return envelope("unreachable", 503, error.message);
  }
  if (error instanceof EgressBlockedError) {
    return envelope("blocked", 502, "Outbound request blocked");
  }
  if (error instanceof JmapSetError) {
    return envelope("set_rejected", 422, error.message, {
      failures: error.failures.map(({ id, type, kind, properties }) => ({
        id,
        type,
        kind,
        properties,
      })),
    });
  }
  if (error instanceof JmapMethodError) {
    return envelope("method", 502, error.message, { type: error.type });
  }
  if (error instanceof JmapHttpError) {
    return envelope("http", 502, error.message);
  }
  if (error instanceof JmapProtocolError) {
    return envelope("protocol", 502, error.message);
  }
  return envelope("unknown", 500, "Unexpected error");
}
