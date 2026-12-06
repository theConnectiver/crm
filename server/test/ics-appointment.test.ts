import { describe, expect, it } from "vitest";
import { buildIcs, parseIcs, type IcsEvent } from "../src/calendar/ics.ts";

const event = (over: Partial<IcsEvent>): IcsEvent => ({
  uid: "u1@crm",
  title: "Review",
  start: "2026-12-01T09:00:00Z",
  end: "2026-12-01T10:00:00Z",
  allDay: false,
  timeZone: null,
  location: null,
  description: null,
  status: "confirmed",
  sequence: 0,
  organizer: { email: "a@example.test", name: null },
  attendees: [],
  ...over,
});
const unfold = (ics: string) => ics.replace(/\r\n /g, "");
const wrap = (lines: string[]) =>
  [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:x@y",
    "SUMMARY:S",
    "ORGANIZER:mailto:o@x.test",
    ...lines,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

describe("ics appointments: all-day and time zones", () => {
  it("writes and reads back an all-day event as VALUE=DATE with an exclusive end", () => {
    const ics = unfold(
      buildIcs(event({ allDay: true, start: "2026-12-24", end: "2026-12-26" })),
    );

    expect(ics).toContain("DTSTART;VALUE=DATE:20261224");
    expect(ics).toContain("DTEND;VALUE=DATE:20261226");
    expect(ics).not.toContain("TZID");
    expect(parseIcs(ics)).toMatchObject({
      allDay: true,
      start: "2026-12-24",
      end: "2026-12-26",
      timeZone: null,
    });
  });

  it("writes the wall time of the zone, daylight saving included, and reads the same instant back", () => {
    const winter = unfold(buildIcs(event({ timeZone: "Europe/Paris" })));
    const summer = unfold(
      buildIcs(
        event({
          timeZone: "Europe/Paris",
          start: "2026-07-01T09:00:00Z",
          end: "2026-07-01T10:00:00Z",
        }),
      ),
    );
    const newYork = unfold(
      buildIcs(
        event({
          timeZone: "America/New_York",
          start: "2026-07-01T14:00:00Z",
          end: "2026-07-01T15:00:00Z",
        }),
      ),
    );

    expect(winter).toContain("DTSTART;TZID=Europe/Paris:20261201T100000");
    expect(summer).toContain("DTSTART;TZID=Europe/Paris:20260701T110000");
    expect(newYork).toContain("DTSTART;TZID=America/New_York:20260701T100000");
    expect(parseIcs(summer)).toMatchObject({
      allDay: false,
      start: "2026-07-01T09:00:00Z",
      end: "2026-07-01T10:00:00Z",
      timeZone: "Europe/Paris",
    });
  });

  it("keeps plain UTC events byte-compatible with before", () => {
    const ics = unfold(buildIcs(event({})));

    expect(ics).toContain("DTSTART:20261201T090000Z");
    expect(ics).toContain("DTEND:20261201T100000Z");
    expect(parseIcs(ics)).toMatchObject({
      allDay: false,
      timeZone: null,
      start: "2026-12-01T09:00:00Z",
    });
  });

  it("reads a Windows zone name from another client as the IANA zone", () => {
    const parsed = parseIcs(
      wrap([
        "DTSTART;TZID=Romance Standard Time:20261201T100000",
        "DTEND;TZID=Romance Standard Time:20261201T110000",
      ]),
    );

    expect(parsed).toMatchObject({
      start: "2026-12-01T09:00:00Z",
      end: "2026-12-01T10:00:00Z",
      timeZone: "Europe/Paris",
    });
  });

  it("gives an all-day event without DTEND a one-day length", () => {
    const parsed = parseIcs(wrap(["DTSTART;VALUE=DATE:20261231"]));

    expect(parsed).toMatchObject({
      allDay: true,
      start: "2026-12-31",
      end: "2027-01-01",
    });
  });

  it("refuses floating times, impossible dates and a mix of date and time", () => {
    expect(
      parseIcs(wrap(["DTSTART:20261201T100000", "DTEND:20261201T110000"])),
    ).toBeNull();
    expect(
      parseIcs(
        wrap(["DTSTART;VALUE=DATE:20260230", "DTEND;VALUE=DATE:20260301"]),
      ),
    ).toBeNull();
    expect(
      parseIcs(wrap(["DTSTART;VALUE=DATE:20261201", "DTEND:20261202T000000Z"])),
    ).toBeNull();
  });

  it("never writes an unsafe zone name into a TZID parameter", () => {
    const ics = unfold(buildIcs(event({ timeZone: "Europe/Paris;X-EVIL=1" })));

    expect(ics).not.toContain("TZID");
    expect(ics).toContain("DTSTART:20261201T090000Z");
  });
});
