import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseInvitation } from "../src/calendar/icsInbound.ts";
import {
  invitationToEvent,
  organizerOf,
} from "../src/intake/invitationEvent.ts";

const eventFor = (fixture: string, me = "bob@example.test") => {
  const parsed = parseInvitation(
    readFileSync(
      new URL(`./fixtures/imip/${fixture}.ics`, import.meta.url),
      "utf8",
    ),
  );
  if (!parsed.ok) throw new Error(parsed.error);
  return invitationToEvent(parsed.invitation, me, "cal-1");
};

describe("invitation as a JSCalendar event", () => {
  it("keeps the wall time and zone of a Paris invitation, tentative, in the given calendar", () => {
    expect(eventFor("outlook-windows-tz")).toMatchObject({
      status: "tentative",
      start: "2026-12-10T10:00:00",
      timeZone: "Europe/Paris",
      duration: "PT1H30M",
      calendarIds: { "cal-1": true },
    });
  });

  it("stores a day without time and its length in days", () => {
    expect(eventFor("apple-allday")).toMatchObject({
      showWithoutTime: true,
      duration: expect.stringMatching(/^P\d+D$/),
    });
  });

  it("stores the recurrence rule and an end date", () => {
    expect(eventFor("recurring-monthly-until").recurrenceRules).toEqual([
      {
        "@type": "RecurrenceRule",
        frequency: "monthly",
        interval: 1,
        until: "2027-12-31T00:00:00",
      },
    ]);
  });

  it("marks the person's own answer tentative and reads the organizer back", () => {
    const event = eventFor("gmail-request");
    const own = Object.values(event.participants as object).find(
      (p: { email: string }) => p.email === "bob@example.test",
    );
    expect(own).toMatchObject({ participationStatus: "tentative" });
    expect(organizerOf(event)).toBe("alice@example.com");
  });
});
