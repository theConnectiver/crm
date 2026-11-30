export type LogDestination = { write(line: string): void };

export const REDACTED = "[REDACTED]";

/** Header and body paths that are always censored by pino. */
export const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'res.headers["set-cookie"]',
];

/**
 * Wrap a log destination so that any configured secret value found anywhere in
 * a serialized line (message, nested field, error text) is masked.
 */
export function createMaskingStream(
  secrets: readonly string[],
  sink: (line: string) => void = (line) => process.stdout.write(line),
  /** Boxed secrets (the administration key): they mask themselves. */
  boxes: readonly { redact(text: string): string }[] = [],
): LogDestination {
  const values = secrets.filter((secret) => secret.length > 0);
  return {
    write(line: string) {
      let out = line;
      for (const secret of values) {
        // A JSON line holds the value either raw or JSON-escaped.
        out = out.split(secret).join(REDACTED);
        const escaped = JSON.stringify(secret).slice(1, -1);
        if (escaped !== secret) out = out.split(escaped).join(REDACTED);
      }
      for (const box of boxes) out = box.redact(out);
      sink(out);
    },
  };
}
