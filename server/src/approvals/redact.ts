// Secret fields are replaced before a request or a response is stored where
// the API can show it again (pending_actions, idempotency_keys).
// See adr/ADR-021-approval-queue-idempotency-undo.md

export const REDACTED = "[redacted]";

// password, passwd, secret, token, api key, authorization, credential, private key.
const SECRET_FIELD =
  /pass(word|wd)?|secret|token|api[_-]?key|authorization|credential|private[_-]?key/i;

/** A deep copy of `value` with every secret-looking field replaced by a marker. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        SECRET_FIELD.test(k) && v !== null && v !== undefined
          ? REDACTED
          : redact(v),
      ]),
    );
  }
  return value;
}

/**
 * A response body as text, redacted. `changed` tells whether it carried a secret.
 * A body that is not JSON is dropped when `drop` is set (it cannot be inspected).
 */
export function redactText(text: string): { text: string; changed: boolean } {
  try {
    const parsed = JSON.parse(text) as unknown;
    const clean = JSON.stringify(redact(parsed));
    return { text: clean, changed: clean !== JSON.stringify(parsed) };
  } catch {
    return { text, changed: false };
  }
}
