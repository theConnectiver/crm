// JSContact (RFC 9553) <-> `contact_refs` mirror columns. See
// docs/stalwart-jscontact-mapping.md for the table and the preservation rules.
//
// Two directions:
//  - `toMirror(card)` reads the mapped fields out of a card.
//  - `applyMirror(base, input)` returns a NEW card where only mapped fields
//    changed; every other property and sub-property of `base` is kept as is.

import type { JsonObject } from "./client.ts";

export type ContactType = "Work" | "Home" | "Other";

export type MirrorEmail = { email: string; type: ContactType };
export type MirrorPhone = { number: string; type: ContactType };

/** The mirror columns that come from Stalwart (CRM-only columns are absent). */
export type MirrorFields = {
  first_name: string | null;
  last_name: string | null;
  title: string | null;
  background: string | null;
  linkedin_url: string | null;
  avatar: { src: string } | null;
  email_jsonb: MirrorEmail[];
  phone_jsonb: MirrorPhone[];
};

export type MirrorValues = MirrorFields & {
  /** Name of the first organization; the sync resolves it to `company_id`. */
  companyName: string | null;
};

/** `undefined` leaves a field untouched, `null` or `[]` clears it. */
export type MirrorInput = Partial<MirrorValues>;

const isObject = (v: unknown): v is JsonObject =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const entries = (v: unknown): [string, JsonObject][] =>
  isObject(v)
    ? Object.entries(v).filter((e): e is [string, JsonObject] => isObject(e[1]))
    : [];

/** Entries in display order: `pref` ascending (1 is best), then insertion order. */
function ordered(v: unknown): [string, JsonObject][] {
  const list = entries(v);
  const pref = (e: JsonObject) => (typeof e.pref === "number" ? e.pref : 101);
  return list
    .map((e, i) => ({ e, i }))
    .sort((a, b) => pref(a.e[1]) - pref(b.e[1]) || a.i - b.i)
    .map(({ e }) => e);
}

function typeOf(entry: JsonObject): ContactType {
  const contexts = isObject(entry.contexts) ? entry.contexts : {};
  if (contexts.work === true) return "Work";
  if (contexts.private === true) return "Home";
  return "Other";
}

function contextsFor(type: ContactType): JsonObject | undefined {
  if (type === "Work") return { work: true };
  if (type === "Home") return { private: true };
  return undefined;
}

const text = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 ? v : null;

const isLinkedIn = (uri: unknown): boolean => {
  if (typeof uri !== "string") return false;
  try {
    const host = new URL(uri).hostname.toLowerCase();
    return host === "linkedin.com" || host.endsWith(".linkedin.com");
  } catch {
    return false;
  }
};

function nameComponent(card: JsonObject, kind: string): string | null {
  const name = card.name;
  const components =
    isObject(name) && Array.isArray(name.components) ? name.components : [];
  const found = components.find((c) => isObject(c) && c.kind === kind);
  return isObject(found) ? text(found.value) : null;
}

/** Read the mapped fields out of a card. Unmapped properties are ignored here. */
export function toMirror(card: JsonObject): MirrorValues {
  const photo = ordered(card.media).find(
    ([, m]) => m.kind === "photo" && typeof m.uri === "string",
  );
  const linkedin =
    ordered(card.links).find(([, l]) => isLinkedIn(l.uri)) ??
    ordered(card.onlineServices).find(([, s]) => isLinkedIn(s.uri));
  return {
    first_name: nameComponent(card, "given"),
    last_name: nameComponent(card, "surname"),
    title: text(
      ordered(card.titles).find(([, t]) => t.kind !== "role")?.[1].name,
    ),
    background: text(ordered(card.notes)[0]?.[1].note),
    linkedin_url: linkedin ? text(linkedin[1].uri) : null,
    avatar: photo ? { src: photo[1].uri as string } : null,
    email_jsonb: ordered(card.emails).flatMap(([, e]) =>
      typeof e.address === "string" && e.address
        ? [{ email: e.address, type: typeOf(e) }]
        : [],
    ),
    phone_jsonb: ordered(card.phones).flatMap(([, p]) =>
      typeof p.number === "string" && p.number
        ? [{ number: p.number, type: typeOf(p) }]
        : [],
    ),
    companyName: text(ordered(card.organizations)[0]?.[1].name),
  };
}

// ---- writing ---------------------------------------------------------------

/** Ids are only unique inside one card: the smallest unused `<prefix><n>`. */
const newId = (prefix: string, taken: Record<string, unknown>): string => {
  let n = 1;
  while (`${prefix}${n}` in taken) n++;
  return `${prefix}${n}`;
};

/**
 * Replace a typed-entry map (emails, phones) with `wanted`. An existing entry
 * with the same value is kept whole (label, pref, features, unknown keys); only
 * its context changes when the requested type differs.
 */
function mergeValueEntries<T extends { type: ContactType }>(
  existing: unknown,
  wanted: readonly T[],
  valueKey: "address" | "number",
  read: (t: T) => string,
  entryType: string,
  prefix: string,
): JsonObject | undefined {
  const old = entries(existing);
  const next: JsonObject = {};
  for (const item of wanted) {
    const value = read(item);
    const match = old.find(([id, e]) => e[valueKey] === value && !(id in next));
    const id =
      match?.[0] ?? newId(prefix, { ...Object.fromEntries(old), ...next });
    const base: JsonObject = match
      ? { ...match[1] }
      : { "@type": entryType, [valueKey]: value };
    if (!match || typeOf(base) !== item.type) {
      // Only `work` and `private` are ours; other contexts stay.
      const contexts: JsonObject = isObject(base.contexts)
        ? { ...base.contexts }
        : {};
      delete contexts.work;
      delete contexts.private;
      Object.assign(contexts, contextsFor(item.type));
      if (Object.keys(contexts).length > 0) base.contexts = contexts;
      else delete base.contexts;
    }
    next[id] = base;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function applyName(
  card: JsonObject,
  input: MirrorInput,
): JsonObject | undefined {
  if (input.first_name === undefined && input.last_name === undefined) {
    return card.name as JsonObject | undefined;
  }
  const name: JsonObject = isObject(card.name)
    ? { ...card.name }
    : { "@type": "Name" };
  const oldComponents = Array.isArray(name.components)
    ? (name.components as unknown[])
    : [];
  const wanted: [string, string | null | undefined][] = [
    ["given", input.first_name],
    ["surname", input.last_name],
  ];
  let components = [...oldComponents];
  for (const [kind, value] of wanted) {
    if (value === undefined) continue;
    const at = components.findIndex((c) => isObject(c) && c.kind === kind);
    if (value === null || value === "") {
      if (at >= 0) components.splice(at, 1);
    } else if (at >= 0) {
      components[at] = { ...(components[at] as JsonObject), value };
    } else {
      const entry = { "@type": "NameComponent", kind, value };
      // Given name before surname; other components keep their place.
      const surnameAt = components.findIndex(
        (c) => isObject(c) && c.kind === "surname",
      );
      if (kind === "given" && surnameAt >= 0)
        components.splice(surnameAt, 0, entry);
      else components = [...components, entry];
    }
  }
  const given = nameComponent({ name: { components } }, "given");
  const surname = nameComponent({ name: { components } }, "surname");
  const full = [given, surname].filter(Boolean).join(" ");
  if (components.length === 0) return undefined;
  name.components = components;
  // `full` follows the parts it was derived from; a free-form value is kept
  // only if neither part changed.
  name.full = full || name.full;
  if (name.isOrdered === undefined) name.isOrdered = true;
  return name;
}

/** Set, update or clear the first entry of a map; other entries are kept. */
function applyFirst(
  existing: unknown,
  value: string | null | undefined,
  key: string,
  create: () => JsonObject,
  prefix: string,
  pick: (e: [string, JsonObject]) => boolean = () => true,
): JsonObject | undefined {
  if (value === undefined) return existing as JsonObject | undefined;
  const list = ordered(existing);
  const target = list.find(pick);
  const next: JsonObject = isObject(existing) ? { ...existing } : {};
  if (value === null || value === "") {
    if (target) delete next[target[0]];
  } else if (target) {
    next[target[0]] = { ...target[1], [key]: value };
  } else {
    next[newId(prefix, next)] = { ...create(), [key]: value };
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Return a new card with the mapped fields of `input` applied on top of
 * `base` (or on an empty card for a create). Nothing is mutated.
 */
export function applyMirror(
  base: JsonObject | undefined,
  input: MirrorInput,
): JsonObject {
  const card: JsonObject = base
    ? { ...base }
    : { "@type": "Card", version: "1.0", kind: "individual" };
  const set = (key: string, value: unknown) => {
    if (value === undefined) delete card[key];
    else card[key] = value;
  };

  set("name", applyName(card, input));
  if (input.email_jsonb !== undefined) {
    set(
      "emails",
      mergeValueEntries(
        card.emails,
        input.email_jsonb,
        "address",
        (e) => e.email,
        "EmailAddress",
        "e",
      ),
    );
  }
  if (input.phone_jsonb !== undefined) {
    set(
      "phones",
      mergeValueEntries(
        card.phones,
        input.phone_jsonb,
        "number",
        (p) => p.number,
        "Phone",
        "p",
      ),
    );
  }
  if (input.companyName !== undefined) {
    set(
      "organizations",
      applyFirst(
        card.organizations,
        input.companyName,
        "name",
        () => ({ "@type": "Organization" }),
        "o",
      ),
    );
  }
  if (input.title !== undefined) {
    set(
      "titles",
      applyFirst(
        card.titles,
        input.title,
        "name",
        () => ({ "@type": "Title", kind: "title" }),
        "t",
        ([, t]) => t.kind !== "role",
      ),
    );
  }
  if (input.background !== undefined) {
    set(
      "notes",
      applyFirst(
        card.notes,
        input.background,
        "note",
        () => ({ "@type": "Note" }),
        "n",
      ),
    );
  }
  if (input.linkedin_url !== undefined) {
    set(
      "links",
      applyFirst(
        card.links,
        input.linkedin_url,
        "uri",
        () => ({ "@type": "Link", kind: "contact" }),
        "l",
        ([, l]) => isLinkedIn(l.uri),
      ),
    );
  }
  if (input.avatar !== undefined) {
    set(
      "media",
      applyFirst(
        card.media,
        input.avatar?.src ?? null,
        "uri",
        () => ({ "@type": "Media", kind: "photo" }),
        "m",
        ([, m]) => m.kind === "photo",
      ),
    );
  }
  return card;
}

const isMapOfObjects = (v: unknown): v is Record<string, JsonObject> =>
  isObject(v) &&
  Object.keys(v).length > 0 &&
  Object.values(v).every((e) => isObject(e));

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * JMAP `update` patch for `ContactCard/set`, by path (RFC 8620 PatchObject).
 * Only what differs between `before` (the card as read) and `after` is sent:
 *  - a changed field of an entry: `emails/e1/address`, `phones/p1/contexts`;
 *  - an added entry: `emails/e2`;
 *  - a removed entry: `emails/e1: null`, only if `before` held it and `after`
 *    does not (an explicit removal relative to the card that was read).
 * An entry added on the server after the read is in neither card, so it is
 * never part of the patch and survives the write. Arrays (`name/components`)
 * and scalars are replaced whole at their own path.
 */
export function diffCards(before: JsonObject, after: JsonObject): JsonObject {
  const patch: JsonObject = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === "id") continue;
    const b = before[key];
    const a = after[key];
    if (same(b, a)) continue;
    if (isObject(b) && isObject(a)) {
      diffMap(patch, key, b, a);
    } else if (a === undefined && isMapOfObjects(b)) {
      for (const id of Object.keys(b)) patch[`${key}/${id}`] = null;
    } else {
      patch[key] = a === undefined ? null : a;
    }
  }
  return patch;
}

function diffMap(patch: JsonObject, key: string, b: JsonObject, a: JsonObject) {
  for (const id of new Set([...Object.keys(b), ...Object.keys(a)])) {
    const bv = b[id];
    const av = a[id];
    if (same(bv, av)) continue;
    const path = `${key}/${id}`;
    if (isObject(bv) && isObject(av)) {
      for (const field of new Set([...Object.keys(bv), ...Object.keys(av)])) {
        if (!same(bv[field], av[field])) {
          patch[`${path}/${field}`] =
            av[field] === undefined ? null : av[field];
        }
      }
    } else {
      patch[path] = av === undefined ? null : av;
    }
  }
}

/** Convenience for `ContactCard/set` create: add the address book membership. */
export function newContactCard(
  input: MirrorInput,
  addressBookId: string,
): JsonObject {
  return {
    ...applyMirror(undefined, input),
    addressBookIds: { [addressBookId]: true },
  };
}
