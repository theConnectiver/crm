import { useCallback } from "react";
import { useTranslate } from "ra-core";

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** Message keys of the `crm.errors` catalogue. */
export const ERROR_KEY_PREFIX = "crm.errors.";

const STATUS_KEYS: Record<number, string> = {
  400: "crm.errors.invalid_request",
  401: "crm.errors.session_expired",
  403: "crm.errors.forbidden",
  404: "crm.errors.not_found",
  409: "crm.errors.conflict",
  413: "crm.errors.too_large",
  422: "crm.errors.invalid_request",
  429: "crm.errors.too_many_requests",
  501: "crm.errors.not_implemented",
  502: "crm.errors.unavailable",
  503: "crm.errors.unavailable",
  504: "crm.errors.unavailable",
};

/** The catalogue key that tells a person what an HTTP status means. */
export const errorKeyForStatus = (status: number): string =>
  STATUS_KEYS[status] ??
  (status >= 500 ? "crm.errors.server" : "crm.errors.generic");

// Stable causes the server names in `body.code` when the mail server it relies
// on fails; each gets its own sentence instead of the generic status one.
const UPSTREAM_CODES = new Set([
  "unreachable",
  "timeout",
  "not_configured",
  "config",
  "key_refused",
]);

const upstreamKeyOf = (error: unknown): string | undefined => {
  const code = (error as { body?: { code?: unknown } } | null)?.body?.code;
  return typeof code === "string" && UPSTREAM_CODES.has(code)
    ? "crm.errors.upstream"
    : undefined;
};

// Validation messages the server sends (zod rules of `server/src`), matched on
// their English text and shown in French. An unknown text never reaches the
// screen: it falls back to the status sentence.
const KNOWN_VALIDATIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/must be a domain name/i, "crm.errors.validation.domain"],
  [/must be an email address/i, "crm.errors.validation.email"],
  [
    /must be the part of the address before the @/i,
    "crm.errors.validation.local_part",
  ],
  [
    /must be an address or a domain written @/i,
    "crm.errors.validation.address_or_domain",
  ],
  [/must be an IP address or a CIDR/i, "crm.errors.validation.ip_network"],
  [/invalid DKIM selector/i, "crm.errors.validation.dkim_selector"],
  [/must be snake_case/i, "crm.errors.validation.snake_case"],
  [/must be unique/i, "crm.errors.validation.unique"],
  [/end must be after the start/i, "crm.errors.validation.end_after_start"],
];

const statusOf = (error: unknown): number | undefined => {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return undefined;
  }
  const status = Number((error as { status: unknown }).status);
  return Number.isFinite(status) ? status : undefined;
};

const messageOf = (error: unknown): string =>
  error instanceof Error
    ? error.message
    : typeof error === "string"
      ? error
      : "";

/** The catalogue key that describes a failed call. */
export const errorKey = (error: unknown): string => {
  const message = messageOf(error);
  const upstream = upstreamKeyOf(error);
  if (upstream) return upstream;
  const key = (error as { key?: unknown } | null)?.key;
  if (typeof key === "string" && key.startsWith(ERROR_KEY_PREFIX)) return key;
  if (message.startsWith(ERROR_KEY_PREFIX)) return message;
  const body = (error as { body?: unknown } | null)?.body;
  if (
    typeof body === "object" &&
    body !== null &&
    (body as { code?: unknown }).code === "DELETE_BLOCKED_FOREIGN_CHILDREN"
  ) {
    return "crm.errors.delete_blocked_foreign_children";
  }
  const status = statusOf(error);
  if (status === undefined) {
    // fetch rejects with a TypeError when the network is down.
    return error instanceof TypeError
      ? "crm.errors.offline"
      : "crm.errors.generic";
  }
  if (status === 400 || status === 422) {
    const known = KNOWN_VALIDATIONS.find(([pattern]) => pattern.test(message));
    if (known) return known[1];
  }
  return errorKeyForStatus(status);
};

/** A French sentence for a failed call, never the raw server text. */
export const errorText = (translate: Translate, error: unknown): string =>
  translate(errorKey(error));

export const useErrorText = () => {
  const translate = useTranslate();
  return useCallback(
    (error: unknown) => errorText(translate as Translate, error),
    [translate],
  );
};
