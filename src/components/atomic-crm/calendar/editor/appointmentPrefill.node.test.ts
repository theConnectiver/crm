import { describe, expect, it } from "vitest";
import { appointmentPrefill } from "./appointmentPrefill";

const message = {
  subject: "Point projet",
  from: [{ name: "Zoe Martin", email: "Zoe@Example.test" }],
  to: [
    { name: null, email: "a@example.test" },
    { name: "Zoe again", email: "zoe@example.test" },
  ],
  cc: [{ name: "  ", email: "not-an-address" }],
};

describe("appointment prefill", () => {
  it("turns the detected appointment and the thread into the creation payload", () => {
    const input = appointmentPrefill(
      {
        start: "2099-01-12T14:00:00+01:00",
        end: "2099-01-12T16:00:00+01:00",
        title: "Réunion",
        place: " bureau ",
      },
      message,
      "Rendez-vous",
    );

    expect(input).toEqual({
      title: "Réunion",
      start: "2099-01-12T13:00:00Z",
      end: "2099-01-12T15:00:00Z",
      location: "bureau",
      participants: [
        { email: "zoe@example.test", name: "Zoe Martin" },
        { email: "a@example.test", name: null },
      ],
    });
  });

  it("lasts one hour when the text gives no end, or an end before the start", () => {
    const base = { start: "2099-07-02T09:30:00+02:00", title: "Rdv" };

    expect(appointmentPrefill(base, message, "x").end).toBe(
      "2099-07-02T08:30:00Z",
    );
    expect(
      appointmentPrefill(
        { ...base, end: "2099-07-02T09:00:00+02:00" },
        message,
        "x",
      ).end,
    ).toBe("2099-07-02T08:30:00Z");
  });

  it("falls back to the subject, then to the given title, and has no place when none was read", () => {
    const candidate = { start: "2099-01-12T14:00:00+01:00", title: "  " };

    expect(appointmentPrefill(candidate, message, "Rendez-vous").title).toBe(
      "Point projet",
    );
    const noSubject = { ...message, subject: " " };
    const input = appointmentPrefill(candidate, noSubject, "Rendez-vous");
    expect(input.title).toBe("Rendez-vous");
    expect(input.location).toBeNull();
  });
});
