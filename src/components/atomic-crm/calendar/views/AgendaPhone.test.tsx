import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";
import {
  CalendarApiContext,
  type CalendarApi,
  type CalendarInfo,
} from "./calendarApi";
import { CalendarModule } from "./CalendarModule";
import { dayKey, fieldsIn } from "./zonedTime";
import type { CalendarEvent } from "./recurrence";

// The Agenda on a phone (audit M02, M04, M05, M06): every check is a layout
// measure at 390 and 360 px, in a real browser.

const calendars: CalendarInfo[] = [
  { id: "personal", name: "Personal" },
  { id: "work", name: "Work" },
];
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const today = dayKey(fieldsIn(Date.now(), zone));
const events: CalendarEvent[] = Array.from({ length: 9 }, (_, i) => ({
  id: `e${i}`,
  title: `Événement ${i}`,
  start: `${today}T${String(8 + i).padStart(2, "0")}:00:00`,
  duration: "PT1H",
  timeZone: zone,
  calendarIds: { [i % 2 ? "work" : "personal"]: true },
}));
const api: CalendarApi = {
  listAccounts: async () => [{ accountId: "acc-a", email: "a@example.test" }],
  listCalendars: async () => calendars,
  listEventsBefore: async () => events,
};

const Screen = ({ french = false }: { french?: boolean }) => (
  <StoryWrapper {...(french ? { i18nProvider: frenchProvider } : {})}>
    <CalendarApiContext.Provider value={{ ...api }}>
      {/* the 16 px of padding the real <main> puts around the page on a phone */}
      <div className="p-4">
        <CalendarModule initialDay={today} />
      </div>
    </CalendarApiContext.Provider>
  </StoryWrapper>
);

const rect = (el: Element) => el.getBoundingClientRect();
const monthGrid = () =>
  document.querySelector<HTMLElement>("ol.grid:not([aria-hidden])");

describe.each([
  [390, 844],
  [360, 740],
])("Agenda at %i px", (width, height) => {
  beforeEach(async () => {
    await page.viewport(width, height);
  });

  it("starts the month grid in the upper part of the screen, with the new-event button beside the view tabs", async () => {
    await render(<Screen />);
    const title = page.getByRole("heading", { level: 2, name: /20\d\d/ });
    await expect.element(title).toBeVisible();
    await vi.waitFor(() => expect(monthGrid()).not.toBeNull());
    expect(rect(monthGrid()!).top).toBeLessThan(height * 0.45);
    const add = rect(page.getByRole("button", { name: "New event" }).element());
    const tabs = rect(page.getByRole("group", { name: "View" }).element());
    expect(
      Math.abs(add.top + add.height / 2 - (tabs.top + tabs.height / 2)),
    ).toBeLessThan(add.height / 2);
    // title and previous / next on one row, tabs and the button on the next
    const previous = rect(
      page.getByRole("button", { name: "Previous" }).element(),
    );
    expect(Math.abs(previous.top - rect(title.element()).top)).toBeLessThan(
      previous.height,
    );
    expect(add.top).toBeGreaterThan(previous.bottom - 1);
  });

  it("lays the view tabs side by side without overlap, with the French labels", async () => {
    await render(<Screen french />);
    await expect
      .element(page.getByRole("heading", { level: 2, name: /20\d\d/ }))
      .toBeVisible();
    const tabs = page
      .getByRole("group", { name: "Affichage" })
      .element()
      .querySelectorAll("button");
    expect(tabs).toHaveLength(4);
    const boxes = [...tabs].map(rect);
    boxes.forEach((box, i) => {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      if (i > 0) expect(boxes[i - 1].right).toBeLessThanOrEqual(box.left);
    });
    // the label itself is whole, not cut off
    [...tabs].forEach((tab) =>
      expect(tab.scrollWidth).toBeLessThanOrEqual(tab.clientWidth),
    );
  });

  it("keeps the time zone in the sidebar below the grid, with a label that fits", async () => {
    await render(<Screen />);
    const select = page.getByLabelText("Time zone");
    await expect.element(select).toBeVisible();
    await vi.waitFor(() => expect(monthGrid()).not.toBeNull());
    expect(rect(select.element()).top).toBeGreaterThan(
      rect(monthGrid()!).bottom,
    );
    const labels = [...select.element().querySelectorAll("option")].map(
      (option) => option.textContent ?? "",
    );
    expect(labels.every((label) => label.length <= 32)).toBe(true);
    expect(labels.some((label) => /^Paris \(UTC\+[12]\)$/.test(label))).toBe(
      true,
    );
  });

  it("shows the month with events inside the screen width", async () => {
    await render(<Screen />);
    await expect.element(page.getByText("Événement 0").first()).toBeVisible();
    const root = document.documentElement;
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
    for (const chip of page.getByText(/Événement \d/).elements()) {
      expect(rect(chip).right).toBeLessThanOrEqual(width);
    }
  });

  it("shows three days of the week at once, with the current day whole on screen", async () => {
    await render(<Screen />);
    await page.getByRole("button", { name: "Week", exact: true }).click();
    const open = page.getByRole("button", { name: /^Open / });
    await vi.waitFor(() => expect(open.elements()).toHaveLength(7));
    const days = open.elements().map(rect);
    const scroller = open
      .elements()[0]
      .closest<HTMLElement>(".overflow-x-auto")!;
    // No day holds overlapping events: each column is exactly a third of the
    // width right of the 48 px hour gutter, and three of them fit whole.
    const column = (scroller.clientWidth - 48) / 3;
    expect(days[1].left - days[0].left).toBeGreaterThan(column - 1);
    expect(days[1].left - days[0].left).toBeLessThan(column + 1);
    const whole = days.filter(
      (day) => day.left >= 47 && day.right <= width + 1,
    );
    expect(whole.length).toBeGreaterThanOrEqual(3);
    const current = open
      .elements()
      .find((el) => el.getAttribute("aria-current") === "date")!;
    await vi.waitFor(() => {
      expect(rect(current).left).toBeGreaterThanOrEqual(47);
      expect(rect(current).right).toBeLessThanOrEqual(width + 1);
    });
    expect(getComputedStyle(scroller).scrollSnapType).toContain("x");
  });

  it("gives the calendar check boxes a 44 px zone that toggles them", async () => {
    await render(<Screen />);
    const box = page.getByRole("checkbox", { name: "Work" });
    await expect.element(box).toBeVisible();
    const input = box.element() as HTMLInputElement;
    const zone = input.parentElement!.querySelector<HTMLElement>(
      "[data-checkbox-zone]",
    )!;
    expect(rect(zone).width).toBeGreaterThanOrEqual(44);
    expect(rect(zone).height).toBeGreaterThanOrEqual(44);
    expect(rect(input).width).toBeLessThan(24);
    zone.click();
    await vi.waitFor(() => expect(input.checked).toBe(false));
  });
});
