type Translate = (key: string, args?: object) => string;

// Messages stored by server/src/assistant on a failed task, or returned when
// a task is refused. "fetch failed" is what the HTTP client raises when the
// model address cannot be reached.
const FIXED = new Map<string, string>([
  ["The assistant is disabled.", "disabled"],
  ["the assistant is disabled", "disabled"],
  ["Too many assistant tasks are waiting.", "too_many"],
  ["Interrupted by a server restart.", "restart"],
  ["fetch failed", "unreachable"],
  ["The model could not be reached.", "unreachable"],
  ["Stopped: timeout.", "timeout"],
  ["Stopped: max_steps.", "max_steps"],
  ["the assistant has no endpoint or key", "no_endpoint"],
  ["the owner's consent failed", "consent"],
]);

/** French text for a server message of the assistant; never a raw English string. */
export const assistantTaskErrorText = (
  error: string | null | undefined,
  t: Translate,
): string => {
  const key = error ? FIXED.get(error) : undefined;
  if (key) return t(`error.${key}`);
  if (error && /^model endpoint answered \d{3}$/.test(error))
    return t("error.http");
  return t("error.generic");
};
