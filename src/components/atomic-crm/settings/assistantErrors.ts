/** Translate a key under `crm.reglages`, as `useT` does. */
type Translate = (key: string, args?: object) => string;

/** Fixed messages the assistant connection test returns, mapped to a message key. */
const FIXED_ERROR_KEYS = new Map<string, string>([
  ["No endpoint is set.", "assistant.error.no_endpoint"],
  ["No readable key is stored. Enter it again.", "assistant.error.no_key"],
  ["The model did not answer in time.", "assistant.error.timeout"],
  ["The model could not be reached.", "assistant.error.unreachable"],
]);

/** `The model answered HTTP <status>.`, with the status captured. */
const HTTP_ERROR = /^The model answered HTTP (\d{3})\.$/;

/**
 * French text for an error returned by the assistant connection test.
 * Known server messages map to a French message addressed with "vous";
 * anything else falls back to the generic French request-failed message, so
 * a raw English string is never shown.
 */
export const assistantErrorText = (
  error: string | null,
  t: Translate,
): string => {
  if (error === null) return t("failed");
  const key = FIXED_ERROR_KEYS.get(error);
  if (key !== undefined) return t(key);
  const http = HTTP_ERROR.exec(error);
  if (http !== null) return t("assistant.error.http", { status: http[1] });
  return t("failed");
};
