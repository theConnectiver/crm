import { describe, expect, it } from "vitest";
import type { CalendarEvent } from "../views/recurrence";
import { pendingInvitations } from "./pendingInvitations";

const event = (
  id: string,
  mine: Record<string, unknown> | null,
  extra: Partial<CalendarEvent> = {},
): CalendarEvent => ({
  id,
  title: `Event ${id}`,
  start: "2026-12-03T09:00:00",
  timeZone: "UTC",
  participants: {
    o: { name: "Olga", email: "olga@example.test", roles: { owner: true } },
    ...(mine ? { me: mine } : {}),
  },
  ...extra,
});

describe("pending invitations", () => {
  it("keeps the events where this address has not answered, soonest first", () => {
    const list = pendingInvitations(
      [
        event(
          "late",
          { email: "A@example.test", participationStatus: "needs-action" },
          { start: "2026-12-09T09:00:00" },
        ),
        event("soon", {
          email: "a@example.test",
          participationStatus: "needs-action",
        }),
        event("done", {
          email: "a@example.test",
          participationStatus: "accepted",
        }),
        event("other", {
          email: "b@example.test",
          participationStatus: "needs-action",
        }),
        event("mine", null),
        event(
          "gone",
          { email: "a@example.test", participationStatus: "needs-action" },
          { status: "cancelled" },
        ),
      ],
      "a@example.test",
      "UTC",
    );

    expect(list.map((i) => i.eventId)).toEqual(["soon", "late"]);
    expect(list[0]).toMatchObject({ title: "Event soon", from: "Olga" });
  });

  it("reads the address from the iMIP link and never asks the organizer", () => {
    const list = pendingInvitations(
      [
        event("imip", { sendTo: { imip: "mailto:a@example.test" } }),
        {
          id: "own",
          title: "Mine",
          start: "2026-12-03T09:00:00",
          participants: {
            o: { email: "a@example.test", roles: { owner: true } },
          },
        },
      ],
      "a@example.test",
      "UTC",
    );

    expect(list.map((i) => i.eventId)).toEqual(["imip"]);
  });
});
