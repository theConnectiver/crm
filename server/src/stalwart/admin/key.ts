// The administration key, boxed. The raw value lives in a module-private
// WeakMap: the box prints as [REDACTED] in JSON, strings and util.inspect, so
// a log line or a response that includes it cannot leak it.
//
// `unwrapAdminKey` is the only way out. It is not re-exported by ./index.ts,
// and test/stalwart-admin-key.test.ts fails if any file outside
// server/src/stalwart/admin/ imports it.

import { inspect } from "node:util";

export const REDACTED_KEY = "[REDACTED]";

const values = new WeakMap<AdminKey, string>();

export class AdminKey {
  constructor(value: string) {
    if (value.length === 0) throw new TypeError("Empty administration key");
    values.set(this, value);
    Object.freeze(this);
  }

  toJSON(): string {
    return REDACTED_KEY;
  }

  toString(): string {
    return REDACTED_KEY;
  }

  [inspect.custom](): string {
    return `AdminKey(${REDACTED_KEY})`;
  }
}

/**
 * Mask the key (raw and JSON-escaped forms) in a text. Not a method, so the box
 * has no public surface beyond printing as [REDACTED]. Only config.ts binds it
 * (to the log masker); see the placement rule in eslint.config.js.
 */
export function redactAdminKey(key: AdminKey, text: string): string {
  const value = unwrapAdminKey(key);
  const escaped = JSON.stringify(value).slice(1, -1);
  let out = text.split(value).join(REDACTED_KEY);
  if (escaped !== value) out = out.split(escaped).join(REDACTED_KEY);
  return out;
}

/** Internal to server/src/stalwart/admin/. Never import elsewhere. */
export function unwrapAdminKey(key: AdminKey): string {
  const value = values.get(key);
  if (value === undefined) throw new TypeError("Not an AdminKey");
  return value;
}
