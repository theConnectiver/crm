import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { AppointmentsApi } from "../editor/appointmentsApi";
import { CalendarApiContext, type CalendarApi } from "./calendarApi";
import { CalendarModule } from "./CalendarModule";
import type { CalendarEvent } from "./recurrence";
import { instantAt, parseDayKey } from "./zonedTime";

// Drag to move and resize in the week grid (UI-48): Pointer Events dispatched
// on a real layout. 48 px of the grid is one hour, 12 px is 15 minutes.

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
/** A Wednesday far in the past: no now line, the grid opens on the first event. */
const DAY = "2020-03-11";
const NEXT_DAY = "2020-03-12";
const at = (day: string, hour: number, minute = 0) =>
  new Date(instantAt({ ...parseDayKey(day), h: hour, mi: minute }, zone))
    .toISOString()
    .replace(".000Z", "Z");

const timed = (
  id: string,
  title: string,
  hour: number,
  patch: Partial<CalendarEvent> = {},
): CalendarEvent => ({
  id,
  title,
  start: `${DAY}T${String(hour).padStart(2, "0")}:00:00`,
  duration: "PT1H",
  timeZone: zone,
  calendarIds: { personal: true },
  ...patch,
});

const own = timed("own", "Revue budget", 10, { uid: "own@crm" });

const open = async (events: CalendarEvent[]) => {
  const update = vi.fn(async () => ({}) as never);
  const calendarApi: CalendarApi = {
    listAccounts: async () => [{ accountId: "acc-a", email: "a@example.test" }],
    listCalendars: async () => [{ id: "personal", name: "Personal" }],
    listEventsBefore: async () => events,
  };
  await page.viewport(1440, 900);
  await render(
    <StoryWrapper>
      <CalendarApiContext.Provider value={calendarApi}>
        <CalendarModule
          initialDay={DAY}
          appointmentsApi={
            { update } as unknown as Pick<AppointmentsApi, "update">
          }
        />
      </CalendarApiContext.Provider>
    </StoryWrapper>,
  );
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await expect
    .element(page.getByRole("button", { name: `Details: ${events[0]!.title}` }))
    .toBeVisible();
  return { update };
};

const item = (title: string) =>
  page
    .getByRole("button", { name: `Details: ${title}` })
    .element()
    .closest("li")!;
const middle = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};
const fire = (
  target: EventTarget,
  type: string,
  point: { x: number; y: number },
  pointerType = "mouse",
) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      isPrimary: true,
      pointerId: 1,
      pointerType,
      clientX: point.x,
      clientY: point.y,
    }),
  );
const ghost = () => document.querySelector("[data-drag-ghost]");
const columns = () => [...document.querySelectorAll("[data-day-col]")];

describe("Moving an event in the week grid", () => {
  it("moves an event two hours down with the mouse and saves the new time", async () => {
    const { update } = await open([own]);
    const el = item("Revue budget");
    const from = middle(el);
    const to = { x: from.x, y: from.y + 96 };

    fire(el, "pointerdown", from);
    fire(window, "pointermove", to);
    await vi.waitFor(() => expect(ghost()?.textContent).toBe("12:00 - 13:00"));
    expect(document.querySelector("[data-mail-over]")).toBeNull();
    fire(window, "pointerup", to);

    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith("acc-a", "own@crm", {
        start: at(DAY, 12),
        end: at(DAY, 13),
      }),
    );
    await expect
      .element(page.getByText("Event moved: Revue budget"))
      .toBeVisible();
    await vi.waitFor(() =>
      expect(item("Revue budget").textContent).toContain("12:00"),
    );
    expect(ghost()).toBeNull();
  });

  it("moves in 15 minute steps", async () => {
    const { update } = await open([own]);
    const el = item("Revue budget");
    const from = middle(el);
    const to = { x: from.x, y: from.y + 20 };

    fire(el, "pointerdown", from);
    fire(window, "pointermove", to);
    fire(window, "pointerup", to);

    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith("acc-a", "own@crm", {
        start: at(DAY, 10, 30),
        end: at(DAY, 11, 30),
      }),
    );
  });

  it("moves an event to the next day column at the same hour", async () => {
    const { update } = await open([own]);
    const el = item("Revue budget");
    const from = middle(el);
    const to = { x: middle(columns()[3]!).x, y: from.y };

    fire(el, "pointerdown", from);
    fire(window, "pointermove", to);
    fire(window, "pointerup", to);

    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith("acc-a", "own@crm", {
        start: at(NEXT_DAY, 10),
        end: at(NEXT_DAY, 11),
      }),
    );
  });

  it("saves nothing when the event is dropped where it was", async () => {
    const { update } = await open([own]);
    const el = item("Revue budget");
    const from = middle(el);

    fire(el, "pointerdown", from);
    fire(window, "pointermove", { x: from.x, y: from.y + 5 });
    fire(window, "pointerup", { x: from.x, y: from.y + 5 });

    await vi.waitFor(() => expect(ghost()).toBeNull());
    expect(update).not.toHaveBeenCalled();
  });

  it("resizes from the bottom edge in 15 minute steps", async () => {
    const { update } = await open([own]);
    const handle = item("Revue budget").querySelector("[data-resize-handle]")!;
    const from = middle(handle);
    const to = { x: from.x, y: from.y + 28 };

    fire(handle, "pointerdown", from);
    fire(window, "pointermove", to);
    await vi.waitFor(() => expect(ghost()?.textContent).toBe("10:00 - 11:30"));
    fire(window, "pointerup", to);

    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith("acc-a", "own@crm", {
        start: at(DAY, 10),
        end: at(DAY, 11, 30),
      }),
    );
  });

  it("puts the previous time back with Undo", async () => {
    const { update } = await open([own]);
    const el = item("Revue budget");
    const from = middle(el);
    const to = { x: from.x, y: from.y + 96 };
    fire(el, "pointerdown", from);
    fire(window, "pointermove", to);
    fire(window, "pointerup", to);
    await expect
      .element(page.getByText("Event moved: Revue budget"))
      .toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();

    await vi.waitFor(() =>
      expect(update).toHaveBeenLastCalledWith("acc-a", "own@crm", {
        start: at(DAY, 10),
        end: at(DAY, 11),
      }),
    );
    await vi.waitFor(() =>
      expect(item("Revue budget").textContent).toContain("10:00"),
    );
  });

  it("restores the time and says so when the save fails", async () => {
    const { update } = await open([own]);
    update.mockRejectedValueOnce(new Error("boom"));
    const el = item("Revue budget");
    const from = middle(el);
    const to = { x: from.x, y: from.y + 96 };

    fire(el, "pointerdown", from);
    fire(window, "pointermove", to);
    fire(window, "pointerup", to);

    await expect
      .element(
        page.getByText("The event could not be moved. Try again in a moment."),
      )
      .toBeVisible();
    await vi.waitFor(() =>
      expect(item("Revue budget").textContent).toContain("10:00"),
    );
  });

  it("does not move an invitation, a recurring event or an event with no CRM uid", async () => {
    const invitation = timed("inv", "Convocation", 8, {
      uid: "inv@crm",
      participants: {
        o: { email: "boss@example.test", roles: { owner: true } },
        me: { email: "a@example.test", roles: { attendee: true } },
      },
    });
    const weekly = timed("rec", "Hebdo", 12, {
      uid: "rec@crm",
      recurrenceRules: [{ frequency: "weekly" }],
    });
    const external = timed("ext", "Externe", 14);
    const mine = timed("mine", "Le mien", 16, { uid: "mine@crm" });
    const { update } = await open([invitation, weekly, external, mine]);

    expect(document.querySelectorAll("[data-resize-handle]")).toHaveLength(1);
    for (const title of ["Convocation", "Hebdo", "Externe"]) {
      const el = item(title);
      const from = middle(el);
      const to = { x: from.x, y: from.y + 96 };
      fire(el, "pointerdown", from);
      fire(window, "pointermove", to);
      fire(window, "pointerup", to);
    }

    expect(ghost()).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it("still opens the detail on a tap, and not after a drag", async () => {
    await open([own]);

    await page.getByRole("button", { name: "Details: Revue budget" }).click();
    await expect.element(page.getByText("When")).toBeVisible();
  });

  it("does not open the detail when a drag ends on the event", async () => {
    await open([own]);
    const el = item("Revue budget");
    const from = middle(el);
    const to = { x: from.x, y: from.y + 96 };

    fire(el, "pointerdown", from);
    fire(window, "pointermove", to);
    fire(window, "pointerup", to);
    el.querySelector("button")!.click();

    expect(page.getByText("When").elements()).toHaveLength(0);
  });
});

describe("Moving an event with a finger", () => {
  it("starts the drag after a long press and moves the event", async () => {
    const { update } = await open([own]);
    const el = item("Revue budget");
    const from = middle(el);
    const to = { x: from.x, y: from.y + 96 };

    fire(el, "pointerdown", from, "touch");
    await vi.waitFor(() => expect(ghost()).not.toBeNull());
    fire(window, "pointermove", to, "touch");
    fire(window, "pointerup", to, "touch");

    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith("acc-a", "own@crm", {
        start: at(DAY, 12),
        end: at(DAY, 13),
      }),
    );
  });

  it("leaves a finger that moves before the press is long to scroll the page", async () => {
    const { update } = await open([own]);
    const el = item("Revue budget");
    const from = middle(el);
    const to = { x: from.x, y: from.y + 30 };

    fire(el, "pointerdown", from, "touch");
    fire(window, "pointermove", to, "touch");
    // Longer than the 450 ms long press: a drag would have started by now.
    await new Promise((resolve) => setTimeout(resolve, 600));
    fire(window, "pointerup", to, "touch");

    expect(ghost()).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });
});
