import { describe, expect, it } from "vitest";
import {
  parseForm,
  toLocalInput,
  toUtc,
  type FormValues,
} from "./appointmentForm";

const valid: FormValues = {
  title: " Kick-off ",
  start: "2026-12-01T09:00",
  end: "2026-12-01T10:00",
  location: "  ",
  participants: [
    { email: "b@example.test" },
    { email: "guest@outside.test" },
    { email: "c@new.test", name: "Cleo" },
  ],
  dealId: null,
};

describe("appointment form", () => {
  it("turns the fields into what the server takes: UTC times, trimmed text, one entry per guest with its name when known", () => {
    const parsed = parseForm(valid);

    expect(parsed).toEqual({
      ok: true,
      value: {
        title: "Kick-off",
        start: toUtc(valid.start),
        end: toUtc(valid.end),
        location: null,
        participants: [
          { email: "b@example.test" },
          { email: "guest@outside.test" },
          { email: "c@new.test", name: "Cleo" },
        ],
      },
    });
  });

  it.each<[Partial<FormValues>, { key: string; params?: { address: string } }]>(
    [
      [{ title: "  " }, { key: "title_required" }],
      [{ start: "" }, { key: "dates_required" }],
      [{ end: "2026-12-01T08:00" }, { key: "end_after_start" }],
      [
        { participants: [{ email: "ok@example.test" }, { email: "nope" }] },
        { key: "invalid_address", params: { address: "nope" } },
      ],
    ],
  )("refuses %j with a message the person can act on", (change, error) => {
    expect(parseForm({ ...valid, ...change })).toEqual({ ok: false, error });
  });

  it("shows a stored UTC time back as the same instant in the browser's zone", () => {
    const utc = "2026-12-01T09:00:00Z";

    expect(toUtc(toLocalInput(utc))).toBe(utc);
  });
});
