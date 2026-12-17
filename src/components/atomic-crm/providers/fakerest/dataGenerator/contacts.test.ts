import { describe, expect, it } from "vitest";

import generateData from ".";

describe("fake data last_seen", () => {
  it("is null for contacts without activity and the latest note date otherwise", () => {
    // Arrange / Act
    const db = generateData();

    // Assert
    const noteDates = new Map<unknown, number>();
    db.contact_notes.forEach((n) => {
      const t = new Date(n.date).valueOf();
      noteDates.set(
        n.contact_id,
        Math.max(noteDates.get(n.contact_id) ?? 0, t),
      );
    });
    const quiet = db.contacts.filter((c) => !noteDates.has(c.id));
    expect(quiet.length).toBeGreaterThan(0);
    quiet.forEach((c) => expect(c.last_seen).toBeNull());
    db.contacts
      .filter((c) => noteDates.has(c.id))
      .forEach((c) =>
        expect(new Date(c.last_seen!).valueOf()).toBe(noteDates.get(c.id)),
      );
  });
});
