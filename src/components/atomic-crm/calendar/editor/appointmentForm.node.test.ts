import { describe, expect, it } from "vitest";
import {
  parseForm,
  splitAddresses,
  toLocalInput,
  toUtc,
} from "./appointmentForm";

const valid = {
  title: " Kick-off ",
  start: "2026-12-01T09:00",
  end: "2026-12-01T10:00",
  location: "  ",
  participants: "b@example.test; guest@outside.test\nc@new.test",
};

describe("appointment form", () => {
  it("turns the fields into what the server takes: UTC times, trimmed text, one entry per address", () => {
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
          { email: "c@new.test" },
        ],
      },
    });
  });

  it.each([
    [{ title: "  " }, "Indiquez un titre."],
    [{ start: "" }, "Indiquez le début et la fin."],
    [{ end: "2026-12-01T08:00" }, "La fin doit être après le début."],
    [{ participants: "ok@example.test, nope" }, "Adresse invalide : nope"],
  ])("refuses %j with a message the person can act on", (change, error) => {
    expect(parseForm({ ...valid, ...change })).toEqual({ ok: false, error });
  });

  it("splits addresses on lines, commas, semicolons and spaces", () => {
    expect(splitAddresses("a@x.y,b@x.y ; c@x.y\n\nd@x.y")).toHaveLength(4);
  });

  it("shows a stored UTC time back as the same instant in the browser's zone", () => {
    const utc = "2026-12-01T09:00:00Z";

    expect(toUtc(toLocalInput(utc))).toBe(utc);
  });
});
