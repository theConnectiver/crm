import { HttpError } from "ra-core";

import { isPresetMarkerKey } from "../../contacts/lastSeenPresets";

type Filter = Record<string, unknown>;

const NOT_AVAILABLE_OPERATORS = new Set(["cd", "ov"]);

/**
 * Maps a ra-core filter object to the API query string (`field@op=value`).
 * Same convention as ra-data-postgrest: `field@op` keys pass through, a bare
 * key is `eq`, an array is `in`, `null` is `is.null`.
 * `cs` (contains) is served for list fields such as tags: `tags@cs={1,2}`.
 * Logical groups (`@or`, `@and`) and the array operators (`cd`, `ov`)
 * have no equivalent in the records API: they raise a clear error instead of
 * silently returning wrong rows.
 */
export const filterToParams = (filter: Filter = {}): [string, string][] => {
  const params: [string, string][] = [];
  for (const [key, value] of Object.entries(filter)) {
    if (value === undefined || isPresetMarkerKey(key)) continue;
    if (key.startsWith("@")) {
      throw new HttpError(
        `Not available yet: the records API has no ${key} filter group`,
        400,
      );
    }
    const at = key.indexOf("@");
    const field = at === -1 ? key : key.slice(0, at);
    const op = at === -1 ? "" : key.slice(at + 1);
    if (NOT_AVAILABLE_OPERATORS.has(op)) {
      throw new HttpError(
        `Not available yet: the records API has no @${op} operator (field ${field})`,
        400,
      );
    }
    if (op !== "") {
      params.push([key, value === null ? "null" : String(value)]);
    } else if (Array.isArray(value)) {
      params.push([`${field}@in`, value.map(String).join(",")]);
    } else if (value === null) {
      params.push([`${field}@is`, "null"]);
    } else {
      params.push([field, String(value)]);
    }
  }
  return params;
};
