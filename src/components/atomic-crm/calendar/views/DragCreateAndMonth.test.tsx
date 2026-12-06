import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { AppointmentsApi } from "../editor/appointmentsApi";
import { CalendarApiContext, type CalendarApi } from "./calendarApi";
import { CalendarModule } from "./CalendarModule";
import type { CalendarEvent } from "./recurrence";
import { instantAt, parseDayKey } from "./zonedTime";

// Drag to create in the week grid and drag to move in the month (UI-49):
// Pointer Events dispatched on a real layout. 48 px of the grid is one hour.

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
/** A Wednesday far in the past: no now line, the month shows March 2020. */
const DAY = "2020-03-11";
const THIRD = "2020-03-13";
const FOURTH = "2020-03-14";
const HOUR_PX = 48;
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
const mine = timed("mine", "Le mien", 16, { uid: "mine@crm" });
const external = timed("ext", "Externe", 8);

const open = async (
  events: CalendarEvent[],
  { width = 1440, view }: { width?: number; view?: "week" } = {},
) => {
  const update = vi.fn(async () => ({}) as never);
  const create = vi.fn(async () => ({ uid: "new@crm" }) as never);
  const calendarApi: CalendarApi = {
    listAccounts: async () => [{ accountId: "acc-a", email: "a@example.test" }],
    listCalendars: async () => [{ id: "personal", name: "Personal" }],
    listEventsBefore: async () => events,
  };
  await page.viewport(width, 900);
  await render(
    <StoryWrapper>
      <CalendarApiContext.Provider value={calendarApi}>
        <CalendarModule
          initialDay={DAY}
          appointmentsApi={
            { update } as unknown as Pick<AppointmentsApi, "update">
          }
          newEventApi={{ create } as unknown as AppointmentsApi}
        />
      </CalendarApiContext.Provider>
    </StoryWrapper>,
  );
  if (view === "week")
    await page.getByRole("button", { name: "Week", exact: true }).click();
  if (width < 768) {
    // A phone month shows dots: the titles are in a list that screen readers read.
    await vi.waitFor(() =>
      expect(
        document.querySelector(`[data-month-day="${DAY}"] li`),
      ).not.toBeNull(),
    );
  } else {
    await expect
      .element(
        page.getByRole("button", { name: `Details: ${events[0]!.title}` }),
      )
      .toBeVisible();
  }
  return { update, create };
};

afterEach(async () => {
  await page.viewport(1280, 800);
});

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
/** Screen y of a minute of the day in a day column (the grid scrolls, so it is read from the column). */
const yAt = (column: Element, minute: number) =>
  column.getBoundingClientRect().top + (minute / 60) * HOUR_PX;
const cell = (day: string) =>
  document.querySelector<HTMLElement>(`[data-month-day="${day}"]`)!;
const dialogs = () => page.getByRole("dialog").elements();
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));
const toastOf = (text: string) =>
  [...document.querySelectorAll("[data-sonner-toast]")].find((toast) =>
    toast.textContent?.includes(text),
  )!;
const undoIn = (toast: Element) =>
  [...toast.querySelectorAll("button")].find(
    (button) =>
      button.textContent?.includes("Undo") ||
      button.getAttribute("aria-label") === "Undo",
  )!;

describe("Creating an event by dragging over the week grid", () => {
  it("opens the form on the range dragged over an empty slot, in 15 minute steps", async () => {
    const { create } = await open([own], { view: "week" });
    const column = columns()[2]!;
    const x = middle(column).x;
    const from = { x, y: yAt(column, 13 * 60) + 1 };
    const to = { x, y: yAt(column, 14 * 60 + 30) + 1 };

    fire(column, "pointerdown", from);
    fire(window, "pointermove", to);
    await vi.waitFor(() => expect(ghost()?.textContent).toBe("13:00 - 14:30"));
    expect(document.querySelector("[data-mail-over]")).toBeNull();
    fire(window, "pointerup", to);

    await expect
      .element(page.getByRole("dialog", { name: "New event" }))
      .toBeVisible();
    await page.getByRole("textbox", { name: /^Title/ }).fill("Atelier");
    await page.getByRole("button", { name: "Create the event" }).click();
    await vi.waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        "acc-a",
        expect.objectContaining({
          title: "Atelier",
          start: at(DAY, 13),
          end: at(DAY, 14, 30),
          timeZone: zone,
        }),
      ),
    );
    expect(ghost()).toBeNull();
  });

  it("reads a drag upwards and snaps it to quarter hours", async () => {
    await open([own], { view: "week" });
    const column = columns()[2]!;
    const x = middle(column).x;
    const from = { x, y: yAt(column, 15 * 60) + 1 };
    const to = { x, y: yAt(column, 14 * 60 + 20) + 1 };

    fire(column, "pointerdown", from);
    fire(window, "pointermove", to);
    await vi.waitFor(() => expect(ghost()?.textContent).toBe("14:15 - 15:00"));
    fire(window, "pointerup", to);

    await expect
      .element(page.getByRole("dialog", { name: "New event" }))
      .toBeVisible();
  });

  it("opens a one hour range on a long press without moving, with a finger", async () => {
    await open([own], { view: "week" });
    const column = columns()[2]!;
    const point = { x: middle(column).x, y: yAt(column, 13 * 60) + 1 };

    fire(column, "pointerdown", point, "touch");
    await vi.waitFor(() => expect(ghost()?.textContent).toBe("13:00 - 14:00"));
    fire(window, "pointerup", point, "touch");

    await expect
      .element(page.getByRole("dialog", { name: "New event" }))
      .toBeVisible();
  });

  it("creates nothing on a plain click of the empty grid", async () => {
    await open([own], { view: "week" });
    const column = columns()[2]!;
    const point = { x: middle(column).x, y: yAt(column, 13 * 60) + 1 };

    fire(column, "pointerdown", point);
    fire(window, "pointerup", point);
    await settle();

    expect(ghost()).toBeNull();
    expect(dialogs()).toHaveLength(0);
  });

  it("creates nothing when a press starts on an event that cannot move", async () => {
    await open([external, own], { view: "week" });
    const el = item("Externe");
    const from = middle(el);
    const to = { x: from.x, y: from.y + 96 };

    fire(el, "pointerdown", from);
    fire(window, "pointermove", to);
    fire(window, "pointerup", to);
    await settle();

    expect(ghost()).toBeNull();
    expect(dialogs()).toHaveLength(0);
  });

  it("moves a movable event instead of creating when the press starts on it", async () => {
    const { update } = await open([own], { view: "week" });
    const el = item("Revue budget");
    const from = middle(el);
    const to = { x: from.x, y: from.y + 96 };

    fire(el, "pointerdown", from);
    fire(window, "pointermove", to);
    fire(window, "pointerup", to);

    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith("acc-a", "own@crm", {
        start: at(DAY, 12),
        end: at(DAY, 13),
      }),
    );
    expect(dialogs()).toHaveLength(0);
  });

  it("opens an empty form from the New event button after a dragged range was closed", async () => {
    await open([own], { view: "week" });
    const startField = () =>
      page.getByRole("button", { name: "Start", exact: true }).element()
        .textContent;
    await page.getByRole("button", { name: "New event" }).click();
    await expect
      .element(page.getByRole("dialog", { name: "New event" }))
      .toBeVisible();
    const blank = startField();
    await page.getByRole("button", { name: "Close" }).click();
    await vi.waitFor(() => expect(dialogs()).toHaveLength(0));

    const column = columns()[2]!;
    const x = middle(column).x;
    fire(column, "pointerdown", { x, y: yAt(column, 13 * 60) + 1 });
    const to = { x, y: yAt(column, 14 * 60) + 1 };
    fire(window, "pointermove", to);
    fire(window, "pointerup", to);
    await expect
      .element(page.getByRole("dialog", { name: "New event" }))
      .toBeVisible();
    expect(startField()).not.toBe(blank);

    await page.getByRole("button", { name: "Close" }).click();
    await vi.waitFor(() => expect(dialogs()).toHaveLength(0));
    await page.getByRole("button", { name: "New event" }).click();

    await expect
      .element(page.getByRole("dialog", { name: "New event" }))
      .toBeVisible();
    expect(startField()).toBe(blank);
  });
});

describe("Moving an event to another day in the month", () => {
  it("moves an event to another day, same time, and saves it", async () => {
    const { update } = await open([own]);
    const el = item("Revue budget");
    const from = middle(el);
    const to = middle(cell(THIRD));

    fire(el, "pointerdown", from);
    fire(window, "pointermove", to);
    await vi.waitFor(() =>
      expect(cell(THIRD).hasAttribute("data-drop-over")).toBe(true),
    );
    expect(document.querySelector("[data-mail-over]")).toBeNull();
    fire(window, "pointerup", to);

    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith("acc-a", "own@crm", {
        start: at(THIRD, 10),
        end: at(THIRD, 11),
      }),
    );
    await expect
      .element(page.getByText("Event moved: Revue budget"))
      .toBeVisible();
    await vi.waitFor(() =>
      expect(cell(THIRD).textContent).toContain("Revue budget"),
    );
    expect(cell(DAY).textContent).not.toContain("Revue budget");
    expect(document.querySelector("[data-drop-over]")).toBeNull();
  });

  it("saves nothing when the event is dropped on its own day", async () => {
    const { update } = await open([own]);
    const el = item("Revue budget");
    const from = middle(el);
    const to = middle(cell(DAY));

    fire(el, "pointerdown", from);
    fire(window, "pointermove", { x: to.x + 6, y: to.y });
    fire(window, "pointerup", { x: to.x + 6, y: to.y });
    await settle();

    expect(update).not.toHaveBeenCalled();
    expect(document.querySelector("[data-drop-over]")).toBeNull();
  });

  it("puts the event back on its day with Undo", async () => {
    const { update } = await open([own]);
    const el = item("Revue budget");
    const to = middle(cell(THIRD));
    fire(el, "pointerdown", middle(el));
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
      expect(cell(DAY).textContent).toContain("Revue budget"),
    );
  });

  it("does not move an event that cannot move", async () => {
    const { update } = await open([external, own]);
    const el = item("Externe");
    const to = middle(cell(THIRD));

    fire(el, "pointerdown", middle(el));
    fire(window, "pointermove", to);
    fire(window, "pointerup", to);
    await settle();

    expect(update).not.toHaveBeenCalled();
    expect(document.querySelector("[data-drop-over]")).toBeNull();
  });

  it("keeps the toasts of two moves independent", async () => {
    const { update } = await open([own, mine]);
    for (const [title, target] of [
      ["Revue budget", THIRD],
      ["Le mien", FOURTH],
    ] as const) {
      const el = item(title);
      const to = middle(cell(target));
      fire(el, "pointerdown", middle(el));
      fire(window, "pointermove", to);
      fire(window, "pointerup", to);
      await expect
        .element(page.getByText(`Event moved: ${title}`))
        .toBeVisible();
    }

    undoIn(toastOf("Revue budget")).click();

    await vi.waitFor(() =>
      expect(update).toHaveBeenLastCalledWith("acc-a", "own@crm", {
        start: at(DAY, 10),
        end: at(DAY, 11),
      }),
    );
    expect(toastOf("Le mien")).toBeDefined();
    expect(update).not.toHaveBeenCalledWith("acc-a", "mine@crm", {
      start: at(DAY, 16),
      end: at(DAY, 17),
    });
  });
});

describe("Moving an event in the month with a finger", () => {
  it("moves the event of a day to another day after a long press on the cell", async () => {
    const { update } = await open([own], { width: 390 });
    const from = middle(cell(DAY).querySelector("button")!);
    const to = middle(cell(THIRD));

    fire(cell(DAY).querySelector("button")!, "pointerdown", from, "touch");
    await vi.waitFor(() =>
      expect(document.querySelector("[data-drop-over]")).not.toBeNull(),
    );
    fire(window, "pointermove", to, "touch");
    await vi.waitFor(() =>
      expect(cell(THIRD).hasAttribute("data-drop-over")).toBe(true),
    );
    fire(window, "pointerup", to, "touch");

    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith("acc-a", "own@crm", {
        start: at(THIRD, 10),
        end: at(THIRD, 11),
      }),
    );
    await expect
      .element(page.getByText("Event moved: Revue budget"))
      .toBeVisible();
  });

  it("does nothing on a long press of a day whose events cannot move", async () => {
    const { update } = await open([external], { width: 390 });
    const button = cell(DAY).querySelector("button")!;
    const from = middle(button);
    const to = middle(cell(THIRD));

    fire(button, "pointerdown", from, "touch");
    // Longer than the 450 ms long press: a drag would have started by now.
    await new Promise((resolve) => setTimeout(resolve, 600));
    fire(window, "pointermove", to, "touch");
    fire(window, "pointerup", to, "touch");

    expect(document.querySelector("[data-drop-over]")).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });
});
