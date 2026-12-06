import { describe, expect, it } from "vitest";
import { mailEventInput, nextHourSlot } from "./mailEvent";

const zone = "Europe/Paris";
const content = {
  subject: "Point projet",
  from: [{ name: "Zoe Martin", email: "zoe@example.test" }],
  to: [{ name: null, email: "a@example.test" }],
  cc: [],
};
const detected = {
  candidates: [
    {
      start: "2099-01-12T14:00:00+01:00",
      title: "Réunion",
      place: "bureau",
    },
  ],
};
const none = { candidates: [] };
const run = (
  suggestions: typeof detected | typeof none,
  slot: { day: string; hour: number },
  anyDay = false,
) =>
  mailEventInput({
    content,
    suggestions,
    slot,
    zone,
    anyDay,
    fallbackTitle: "Rendez-vous",
  });

describe("event from a dropped mail", () => {
  it("uses the detected appointment when it falls on the dropped day", () => {
    const { input, detected: used } = run(detected, {
      day: "2099-01-12",
      hour: 9,
    });

    expect(used).toBe(true);
    expect(input).toMatchObject({
      title: "Réunion",
      start: "2099-01-12T13:00:00Z",
      end: "2099-01-12T14:00:00Z",
      location: "bureau",
    });
  });

  it("makes a one-hour event at the slot hour, titled by the subject, when the day differs", () => {
    const { input, detected: used } = run(detected, {
      day: "2099-01-13",
      hour: 9,
    });

    expect(used).toBe(false);
    expect(input).toMatchObject({
      title: "Point projet",
      start: "2099-01-13T08:00:00Z",
      end: "2099-01-13T09:00:00Z",
      location: null,
    });
    expect(input.participants.map((p) => p.email)).toEqual([
      "zoe@example.test",
      "a@example.test",
    ]);
  });

  it("makes the same event when nothing was detected", () => {
    const { input, detected: used } = run(none, {
      day: "2099-07-01",
      hour: 17,
    });

    expect(used).toBe(false);
    expect(input.start).toBe("2099-07-01T15:00:00Z");
  });

  it("takes the detected appointment on any day for the reader icon", () => {
    const { input, detected: used } = run(
      detected,
      { day: "2099-03-03", hour: 11 },
      true,
    );

    expect(used).toBe(true);
    expect(input.start).toBe("2099-01-12T13:00:00Z");
  });
});

describe("next hour slot", () => {
  it("is the next whole hour today", () => {
    expect(nextHourSlot(Date.UTC(2099, 0, 12, 10, 30), "UTC")).toEqual({
      day: "2099-01-12",
      hour: 11,
    });
  });

  it("is 09:00 tomorrow from 23:00 on", () => {
    expect(nextHourSlot(Date.UTC(2099, 0, 12, 23, 30), "UTC")).toEqual({
      day: "2099-01-13",
      hour: 9,
    });
  });
});
