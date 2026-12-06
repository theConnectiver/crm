const REGEX_SPECIALS = /[.+?^${}()|[\]\\]/g;

/**
 * Turns a PostgREST `ilike` pattern (`*` is any run of characters) into an
 * anchored regular expression source. FakeRest compiles a `_q` filter value
 * into a case-insensitive RegExp.
 */
export function transformIlikeFilter(value: any) {
  if (typeof value !== "string") {
    throw new Error(
      `Invalid '@ilike' filter value, expected a string, got: ${value}`,
    );
  }
  return `^${value.replace(REGEX_SPECIALS, "\\$&").replace(/\*/g, ".*")}$`;
}
