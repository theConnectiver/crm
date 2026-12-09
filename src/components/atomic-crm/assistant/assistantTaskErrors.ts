type Translate = (key: string, args?: object) => string;

const FIXED = new Map<string, string>([
  ["The assistant is disabled.", "disabled"],
  ["Too many assistant tasks are waiting.", "too_many"],
  ["Interrupted by a server restart.", "restart"],
  ["The model could not be reached.", "unreachable"],
  ["The model did not answer in time.", "timeout"],
  ["No endpoint is set.", "no_endpoint"],
]);

/** French text for a server message of the assistant; never a raw English string. */
export const assistantTaskErrorText = (
  error: string | null | undefined,
  t: Translate,
): string => {
  const key = error ? FIXED.get(error) : undefined;
  if (key) return t(`error.${key}`);
  if (error && /^The model answered HTTP \d{3}\.$/.test(error))
    return t("error.http");
  return t("error.generic");
};
