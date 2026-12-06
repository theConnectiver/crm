import { describe, expect, it } from "vitest";
import {
  DEFAULT_ZONE,
  changeZone,
  initialValues,
  parseForm,
  switchAllDay,
  withStart,
  type FormValues,
} from "./appointmentForm";
import type { Appointment } from "./appointmentsApi";

const valid: FormValues = {
  title: " Kick-off ",
  // 09:00 and 10:00 in Paris (UTC+1 in December)
  start: "2026-12-01T08:00:00.000Z",
  end: "2026-12-01T09:00:00.000Z",
  allDay: false,
  timeZone: "Europe/Paris",
  calendarId: "",
  location: "  ",
  participants: [
    { email: "b@example.test" },
    { email: "guest@outside.test" },
    { email: "c@new.test", name: "Cleo" },
  ],
  dealId: null,
};

const saved: Appointment = {
  uid: "u1@crm",
  accountId: "acc-a",
  contactId: null,
  dealId: null,
  title: "Kick-off",
  start: "2026-12-01T08:00:00Z",
  end: "2026-12-01T09:00:00Z",
  location: null,
  description: null,
  status: "confirmed",
  organizer: "a@example.test",
  participants: [],
  allDay: false,
  calendarId: null,
  timeZone: null,
};

describe("appointment form", () => {
  it("turns a timed event into what the server takes: UTC times without milliseconds, its zone, trimmed text, one entry per guest", () => {
    expect(parseForm(valid)).toEqual({
      ok: true,
      value: {
        title: "Kick-off",
        start: "2026-12-01T08:00:00Z",
        end: "2026-12-01T09:00:00Z",
        allDay: false,
        timeZone: "Europe/Paris",
        location: null,
        participants: [
          { email: "b@example.test" },
          { email: "guest@outside.test" },
          { email: "c@new.test", name: "Cleo" },
        ],
      },
    });
  });

  it("sends an all-day event as dates with an exclusive end and no zone", () => {
    const parsed = parseForm({
      ...valid,
      allDay: true,
      start: "2026-12-30",
      end: "2026-12-31",
    });

    expect(parsed).toMatchObject({
      ok: true,
      value: {
        allDay: true,
        start: "2026-12-30",
        end: "2027-01-01",
        timeZone: null,
      },
    });
  });

  it.each<[Partial<FormValues>, { key: string; params?: { address: string } }]>(
    [
      [{ title: "  " }, { key: "title_required" }],
      [{ start: "" }, { key: "dates_required" }],
      [{ end: "2026-12-01T07:00:00.000Z" }, { key: "end_after_start" }],
      [
        { allDay: true, start: "2026-12-01", end: "" },
        { key: "dates_required" },
      ],
      [
        { allDay: true, start: "2026-12-02", end: "2026-12-01" },
        { key: "end_after_start" },
      ],
      [
        { participants: [{ email: "ok@example.test" }, { email: "nope" }] },
        { key: "invalid_address", params: { address: "nope" } },
      ],
    ],
  )("refuses %j with a message the person can act on", (change, error) => {
    expect(parseForm({ ...valid, ...change })).toEqual({ ok: false, error });
  });

  it("accepts a one-day all-day event whose last day is its first day", () => {
    expect(
      parseForm({
        ...valid,
        allDay: true,
        start: "2026-12-01",
        end: "2026-12-01",
      }),
    ).toMatchObject({
      ok: true,
      value: { start: "2026-12-01", end: "2026-12-02" },
    });
  });

  it("switches to all-day with the day of each time in the chosen zone", () => {
    const next = switchAllDay(
      {
        ...valid,
        timeZone: "Asia/Tokyo",
        // 01:00 on 2 December in Tokyo
        start: "2026-12-01T16:00:00.000Z",
        end: "2026-12-01T17:00:00.000Z",
      },
      true,
    );

    expect(next).toMatchObject({
      allDay: true,
      start: "2026-12-02",
      end: "2026-12-02",
    });
  });

  it("switches back to timed at 09:00 and 10:00 in the zone, both times together", () => {
    const next = switchAllDay(
      { ...valid, allDay: true, start: "2026-12-02", end: "2026-12-03" },
      false,
    );

    expect(next).toMatchObject({
      allDay: false,
      start: "2026-12-02T08:00:00.000Z",
      end: "2026-12-03T09:00:00.000Z",
    });
  });

  it("keeps the wall-clock times when the zone changes", () => {
    const next = changeZone(valid, "America/New_York");

    expect(next).toMatchObject({
      timeZone: "America/New_York",
      start: "2026-12-01T14:00:00.000Z",
      end: "2026-12-01T15:00:00.000Z",
    });
  });

  it("only records the zone for an all-day event", () => {
    const allDay = {
      ...valid,
      allDay: true,
      start: "2026-12-01",
      end: "2026-12-01",
    };

    expect(changeZone(allDay, "Asia/Tokyo")).toEqual({
      ...allDay,
      timeZone: "Asia/Tokyo",
    });
  });

  it("fills an empty end one hour after the start, or on the same day when all-day, and keeps an end already chosen", () => {
    expect(withStart({ ...valid, end: "" }, valid.start).end).toBe(
      "2026-12-01T09:00:00.000Z",
    );
    expect(
      withStart({ ...valid, allDay: true, start: "", end: "" }, "2026-12-05")
        .end,
    ).toBe("2026-12-05");
    expect(withStart(valid, "2026-12-01T07:00:00.000Z").end).toBe(valid.end);
  });

  it("starts empty on the default zone for a new event and shows an all-day event's last day", () => {
    expect(initialValues(undefined, 3, ["a@example.test"])).toMatchObject({
      start: "",
      end: "",
      allDay: false,
      timeZone: DEFAULT_ZONE,
      calendarId: "",
      dealId: 3,
      participants: [{ email: "a@example.test" }],
    });
    expect(
      initialValues(
        {
          ...saved,
          allDay: true,
          start: "2026-12-01",
          end: "2026-12-03",
          calendarId: "cal-2",
        },
        undefined,
        [],
      ),
    ).toMatchObject({
      allDay: true,
      start: "2026-12-01",
      end: "2026-12-02",
      calendarId: "cal-2",
    });
  });

  it("keeps the stored zone of a timed event", () => {
    expect(
      initialValues({ ...saved, timeZone: "Asia/Tokyo" }, undefined, []),
    ).toMatchObject({
      timeZone: "Asia/Tokyo",
      start: saved.start,
      end: saved.end,
    });
  });

  it("opens a new event on the dragged range and its zone, which a saved event ignores", () => {
    const range = {
      start: "2026-12-07T13:00:00.000Z",
      end: "2026-12-07T14:30:00.000Z",
      timeZone: "Asia/Tokyo",
    };
    expect(initialValues(undefined, undefined, [], range)).toMatchObject({
      start: range.start,
      end: range.end,
      timeZone: "Asia/Tokyo",
      allDay: false,
    });
    expect(initialValues(saved, undefined, [], range)).toMatchObject({
      start: saved.start,
      end: saved.end,
    });
  });
});
