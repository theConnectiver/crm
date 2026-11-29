import { describe, expect, it } from "vitest";
import {
  applyMirror,
  diffCards,
  newContactCard,
  toMirror,
  type MirrorValues,
} from "../src/stalwart/mapping.ts";

const full: MirrorValues = {
  first_name: "Ada",
  last_name: "Lovelace",
  title: "Analyst",
  background: "Met at the 2026 conference.",
  linkedin_url: "https://www.linkedin.com/in/ada",
  avatar: { src: "https://cdn.example/ada.png" },
  email_jsonb: [
    { email: "ada@work.example", type: "Work" },
    { email: "ada@home.example", type: "Home" },
    { email: "ada@other.example", type: "Other" },
  ],
  phone_jsonb: [
    { number: "+33 1 23 45 67 89", type: "Work" },
    { number: "+33 6 12 34 56 78", type: "Home" },
  ],
  companyName: "Analytical Engines",
};

// A card as a real server could return it: mapped fields plus much more.
const richCard = {
  id: "c1",
  "@type": "Card",
  version: "1.0",
  uid: "urn:uuid:1234",
  kind: "individual",
  prodId: "-//Other client//EN",
  created: "2026-01-01T00:00:00Z",
  addressBookIds: { ab1: true },
  name: {
    "@type": "Name",
    isOrdered: true,
    full: "Ada King Lovelace",
    components: [
      { "@type": "NameComponent", kind: "given", value: "Ada" },
      { "@type": "NameComponent", kind: "surname2", value: "King" },
      { "@type": "NameComponent", kind: "surname", value: "Lovelace" },
    ],
  },
  nicknames: { n1: { "@type": "Nickname", name: "Countess" } },
  emails: {
    e1: {
      "@type": "EmailAddress",
      address: "ada@work.example",
      contexts: { work: true },
      pref: 1,
      label: "main",
    },
  },
  phones: {
    p1: {
      "@type": "Phone",
      number: "+33 1",
      features: { mobile: true },
      contexts: { work: true },
    },
  },
  addresses: {
    a1: {
      "@type": "Address",
      components: [{ kind: "locality", value: "London" }],
    },
  },
  organizations: {
    o1: { "@type": "Organization", name: "Old Co", sortAs: "old" },
  },
  titles: {
    t1: {
      "@type": "Title",
      kind: "title",
      name: "Old title",
      organizationId: "o1",
    },
  },
  notes: {
    n1: { "@type": "Note", note: "old note", author: { name: "Someone" } },
  },
  anniversaries: {
    b1: { "@type": "Anniversary", kind: "birth", date: { year: 1815 } },
  },
  "example.com:vendorField": { keep: "me" },
};

describe("JSContact mapping", () => {
  it("round-trips every mapped field through a new card", () => {
    const card = applyMirror(undefined, full);
    expect(toMirror(card)).toEqual(full);
    expect(card).toMatchObject({
      "@type": "Card",
      version: "1.0",
      kind: "individual",
    });
  });

  it("round-trips empty values and a card with no mapped data", () => {
    const empty = toMirror({ "@type": "Card", version: "1.0", uid: "x" });
    expect(empty).toEqual({
      first_name: null,
      last_name: null,
      title: null,
      background: null,
      linkedin_url: null,
      avatar: null,
      email_jsonb: [],
      phone_jsonb: [],
      companyName: null,
    });
    expect(toMirror(applyMirror(undefined, empty))).toEqual(empty);
  });

  it("reads mapped fields from a rich card and keeps list order by pref", () => {
    const m = toMirror({
      ...richCard,
      emails: {
        a: { address: "second@x.example", pref: 2 },
        b: { address: "first@x.example", pref: 1, contexts: { private: true } },
      },
    });
    expect(m.email_jsonb).toEqual([
      { email: "first@x.example", type: "Home" },
      { email: "second@x.example", type: "Other" },
    ]);
    expect(m.first_name).toBe("Ada");
    expect(m.last_name).toBe("Lovelace");
    expect(m.companyName).toBe("Old Co");
  });

  it("changes only mapped fields and keeps every unmapped property as is", () => {
    const base = structuredClone(richCard);
    const next = applyMirror(base, {
      first_name: "Augusta",
      title: "Countess",
      companyName: "New Co",
      background: "new note",
    });
    // Input is not mutated.
    expect(base).toEqual(richCard);
    // Unmapped top-level properties are identical.
    for (const key of [
      "uid",
      "prodId",
      "created",
      "addressBookIds",
      "nicknames",
      "addresses",
      "anniversaries",
      "example.com:vendorField",
      "emails",
      "phones",
    ]) {
      expect(next[key]).toEqual(richCard[key as keyof typeof richCard]);
    }
    // Inside mapped properties, unmapped sub-data stays.
    expect(next.organizations).toEqual({
      o1: { ...richCard.organizations.o1, name: "New Co" },
    });
    expect(next.titles).toEqual({
      t1: { ...richCard.titles.t1, name: "Countess" },
    });
    expect(next.notes).toEqual({
      n1: { ...richCard.notes.n1, note: "new note" },
    });
    const name = next.name as typeof richCard.name;
    expect(name.components).toEqual([
      { "@type": "NameComponent", kind: "given", value: "Augusta" },
      richCard.name.components[1],
      richCard.name.components[2],
    ]);
    expect(name.full).toBe("Augusta Lovelace");
    expect(toMirror(next)).toMatchObject({
      first_name: "Augusta",
      last_name: "Lovelace",
      title: "Countess",
    });
  });

  it("leaves untouched what the input does not mention", () => {
    expect(applyMirror(richCard, {})).toEqual(richCard);
  });

  it("keeps an existing email entry whole and changes only its type", () => {
    const next = applyMirror(richCard, {
      email_jsonb: [
        { email: "ada@work.example", type: "Home" },
        { email: "new@x.example", type: "Work" },
      ],
    });
    const emails = next.emails as Record<string, Record<string, unknown>>;
    expect(emails.e1).toEqual({
      "@type": "EmailAddress",
      address: "ada@work.example",
      contexts: { private: true },
      pref: 1,
      label: "main",
    });
    expect(Object.keys(emails)).toHaveLength(2);
    expect(toMirror(next).email_jsonb).toEqual([
      { email: "ada@work.example", type: "Home" },
      { email: "new@x.example", type: "Work" },
    ]);
  });

  it("clears fields with null or an empty list", () => {
    const next = applyMirror(richCard, {
      first_name: null,
      title: null,
      companyName: null,
      email_jsonb: [],
      phone_jsonb: [],
    });
    expect(next.emails).toBeUndefined();
    expect(next.phones).toBeUndefined();
    expect(next.titles).toBeUndefined();
    expect(next.organizations).toBeUndefined();
    expect(toMirror(next)).toMatchObject({
      first_name: null,
      last_name: "Lovelace",
      title: null,
    });
  });

  it("builds a minimal patch with only the changed top-level properties", () => {
    const next = applyMirror(richCard, { title: "Countess", background: null });
    expect(diffCards(richCard, next)).toEqual({
      titles: { t1: { ...richCard.titles.t1, name: "Countess" } },
      notes: null,
    });
    expect(diffCards(richCard, richCard)).toEqual({});
  });

  it("puts a new card in an address book", () => {
    const card = newContactCard({ first_name: "Grace" }, "ab9");
    expect(card.addressBookIds).toEqual({ ab9: true });
    expect(toMirror(card).first_name).toBe("Grace");
  });
});
