import { describe, expect, it } from "vitest";
import { isMovable } from "./moveRules";
import type { CalendarEvent, Occurrence } from "./recurrence";

const ME = "a@example.test";

const occurrence = (patch: Partial<Occurrence> = {}): Occurrence => ({
  key: "e1@2026-12-07T10:00:00",
  eventId: "e1",
  calendarId: "personal",
  title: "Revue",
  startMs: Date.UTC(2026, 11, 7, 10),
  endMs: Date.UTC(2026, 11, 7, 11),
  allDay: false,
  status: "confirmed",
  ...patch,
});

const event = (patch: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: "e1",
  uid: "e1@crm",
  title: "Revue",
  start: "2026-12-07T10:00:00",
  duration: "PT1H",
  timeZone: "UTC",
  calendarIds: { personal: true },
  ...patch,
});

describe("isMovable", () => {
  it("accepts a timed one-off CRM event inside one day", () => {
    expect(isMovable(event(), occurrence(), ME, "UTC")).toBe(true);
  });

  it("refuses an event that is not in the list", () => {
    expect(isMovable(undefined, occurrence(), ME, "UTC")).toBe(false);
  });

  it("refuses an event with no CRM uid (an external calendar's event)", () => {
    expect(isMovable(event({ uid: undefined }), occurrence(), ME, "UTC")).toBe(
      false,
    );
  });

  it("refuses an all-day event", () => {
    expect(
      isMovable(
        event({ showWithoutTime: true }),
        occurrence({ allDay: true }),
        ME,
        "UTC",
      ),
    ).toBe(false);
  });

  it("refuses a cancelled event", () => {
    expect(
      isMovable(event({ status: "cancelled" }), occurrence(), ME, "UTC"),
    ).toBe(false);
  });

  it("refuses a recurring event and an event with overrides", () => {
    expect(
      isMovable(
        event({ recurrenceRules: [{ frequency: "weekly" }] }),
        occurrence(),
        ME,
        "UTC",
      ),
    ).toBe(false);
    expect(
      isMovable(
        event({
          recurrenceOverrides: { "2026-12-14T10:00:00": { title: "x" } },
        }),
        occurrence(),
        ME,
        "UTC",
      ),
    ).toBe(false);
  });

  it("refuses an invitation and accepts an event the account owns", () => {
    const owner = {
      o: { email: "boss@example.test", roles: { owner: true } },
    };
    const invited = {
      ...owner,
      me: { email: ME, roles: { attendee: true } },
    };
    const mine = { o: { email: ME, roles: { owner: true } } };
    expect(
      isMovable(event({ participants: invited }), occurrence(), ME, "UTC"),
    ).toBe(false);
    expect(
      isMovable(event({ participants: mine }), occurrence(), ME, "UTC"),
    ).toBe(true);
  });

  it("refuses an event organized by another address, even when the account is not listed", () => {
    const outsider = {
      o: { email: "boss@example.test", roles: { owner: true } },
    };
    expect(
      isMovable(event({ participants: outsider }), occurrence(), ME, "UTC"),
    ).toBe(false);
  });

  it("refuses an event that runs past midnight", () => {
    expect(
      isMovable(
        event(),
        occurrence({
          startMs: Date.UTC(2026, 11, 7, 23),
          endMs: Date.UTC(2026, 11, 8, 1),
        }),
        ME,
        "UTC",
      ),
    ).toBe(false);
  });
});
