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
import { nowMinutes } from "./layout";
import { dayKey, fieldsIn } from "./zonedTime";
import type { CalendarEvent } from "./recurrence";

// The week grid (UI-46): seven equal columns on a computer, the grid opening
// on the current time or the first event, a now line and an all-day row.
// Every check is a layout measure in a real browser.

const calendars: CalendarInfo[] = [{ id: "personal", name: "Personal" }];
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const today = dayKey(fieldsIn(Date.now(), zone));
/** A week far in the past: it never holds today, so no now line. */
const PAST_DAY = "2020-03-11";
const HOUR_PX = 48;

const timed = (id: string, title: string, day: string, hour: number) => ({
  id,
  title,
  start: `${day}T${String(hour).padStart(2, "0")}:00:00`,
  duration: "PT1H",
  timeZone: zone,
  calendarIds: { personal: true },
});

const Screen = ({
  events,
  day,
  french = false,
}: {
  events: CalendarEvent[];
  day: string;
  french?: boolean;
}) => {
  const api: CalendarApi = {
    listAccounts: async () => [{ accountId: "acc-a", email: "a@example.test" }],
    listCalendars: async () => calendars,
    listEventsBefore: async () => events,
  };
  return (
    <StoryWrapper {...(french ? { i18nProvider: frenchProvider } : {})}>
      <CalendarApiContext.Provider value={api}>
        <CalendarModule initialDay={day} />
      </CalendarApiContext.Provider>
    </StoryWrapper>
  );
};

const openWeek = async (name: string) => {
  await page.getByRole("button", { name, exact: true }).click();
  const days = page.getByRole("button", { name: /^(Open|Ouvrir) / });
  await vi.waitFor(() => expect(days.elements()).toHaveLength(7));
  const scroller = days
    .elements()[0]!
    .closest<HTMLElement>(".overflow-x-auto")!;
  return { days: days.elements(), scroller };
};

const rect = (el: Element) => el.getBoundingClientRect();

describe("Week grid on a computer", () => {
  beforeEach(async () => {
    await page.viewport(1440, 900);
  });

  it("shows the seven days whole, equal, with no sideways scroll, even with four overlapping events", async () => {
    const events = ["A", "B", "C", "D"].map((name, i) =>
      timed(`o${i}`, `Rendez-vous ${name}`, PAST_DAY, 15),
    );
    await render(<Screen events={events} day={PAST_DAY} />);
    const { days, scroller } = await openWeek("Week");
    await expect.element(page.getByText("Rendez-vous A")).toBeVisible();

    expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth);
    const headers = [...scroller.querySelectorAll<HTMLElement>("[data-day]")];
    expect(headers).toHaveLength(7);
    const widths = headers.map((header) => rect(header).width);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
    // Monday is not hidden under the hour gutter
    expect(rect(days[0]!).left).toBeGreaterThanOrEqual(48);
    expect(rect(days[6]!).right).toBeLessThanOrEqual(
      scroller.getBoundingClientRect().right,
    );
    // the four events stay inside their day, side by side
    const column = rect(headers[2]!);
    const chips = ["A", "B", "C", "D"].map((name) =>
      page.getByText(`Rendez-vous ${name}`).element().closest("li")!,
    );
    for (const chip of chips) {
      expect(rect(chip).left).toBeGreaterThanOrEqual(column.left - 1);
      expect(rect(chip).right).toBeLessThanOrEqual(column.right + 1);
    }
    const lefts = new Set(chips.map((chip) => Math.round(rect(chip).left)));
    expect(lefts.size).toBe(4);
    const root = document.documentElement;
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  });

  it("opens on the first event of the week when today is not in it", async () => {
    await render(
      <Screen
        events={[timed("late", "Atelier de l'après-midi", PAST_DAY, 15)]}
        day={PAST_DAY}
      />,
    );
    const { scroller } = await openWeek("Week");
    const chip = page
      .getByText("Atelier de l'après-midi")
      .element()
      .closest("li")!;

    await vi.waitFor(() => {
      expect(rect(chip).top).toBeGreaterThanOrEqual(
        scroller.getBoundingClientRect().top,
      );
      expect(rect(chip).bottom).toBeLessThanOrEqual(
        scroller.getBoundingClientRect().bottom,
      );
    });
    expect(scroller.querySelector("[data-now-line]")).toBeNull();
  });

  it("draws the now line in today's column at the current time and opens on it", async () => {
    await render(<Screen events={[]} day={today} />);
    const { scroller } = await openWeek("Week");
    const line = await vi.waitFor(() => {
      const found = scroller.querySelector<HTMLElement>("[data-now-line]");
      expect(found).not.toBeNull();
      return found!;
    });

    const column = line.parentElement!;
    expect(column.getAttribute("aria-label")).toBe(
      new Intl.DateTimeFormat("en-US", {
        dateStyle: "full",
        timeZone: "UTC",
      }).format(Date.parse(`${today}T00:00:00Z`)),
    );
    const minutes = nowMinutes(Date.now(), zone);
    expect(
      Math.abs(
        rect(line).top +
          rect(line).height / 2 -
          rect(column).top -
          (minutes / 60) * HOUR_PX,
      ),
    ).toBeLessThan(3);
    expect(rect(line).top).toBeGreaterThanOrEqual(
      scroller.getBoundingClientRect().top,
    );
    expect(rect(line).bottom).toBeLessThanOrEqual(
      scroller.getBoundingClientRect().bottom,
    );
    expect(scroller.querySelectorAll("[data-now-line]")).toHaveLength(1);
  });

  it("shows an all-day row above the hours, in French, with the all-day event in its day", async () => {
    const holiday: CalendarEvent = {
      id: "h",
      title: "Jour férié",
      start: `${PAST_DAY}T00:00:00`,
      duration: "P1D",
      timeZone: null,
      showWithoutTime: true,
      calendarIds: { personal: true },
    };
    await render(<Screen events={[holiday]} day={PAST_DAY} french />);
    const { scroller } = await openWeek("Semaine");
    const row = scroller.querySelector<HTMLElement>("[data-all-day-row]")!;
    const chip = page.getByText("Jour férié").element().closest("li")!;

    await expect.element(page.getByText("Jour férié")).toBeVisible();
    expect(row.textContent).toContain("Toute la journée");
    expect(row.contains(chip)).toBe(true);
    const hours = scroller.querySelector("ol[aria-hidden]")!;
    expect(row.compareDocumentPosition(hours)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(scroller.textContent).not.toMatch(/All day/);
  });
});

describe.each([
  [360, 780],
  [390, 844],
  [430, 932],
])("Week grid at %i px", (width, height) => {
  beforeEach(async () => {
    await page.viewport(width, height);
  });

  it("keeps three equal days, 44 px day buttons and no sideways page scroll", async () => {
    await render(<Screen events={[]} day={today} />);
    const { days, scroller } = await openWeek("Week");

    const column = (scroller.clientWidth - 48) / 3;
    const step = rect(days[1]!).left - rect(days[0]!).left;
    expect(Math.abs(step - column)).toBeLessThan(1);
    for (const day of days) {
      expect(rect(day).width).toBeGreaterThanOrEqual(44);
      expect(rect(day).height).toBeGreaterThanOrEqual(44);
    }
    const root = document.documentElement;
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  });

  it("opens on the first event with the all-day row above the hours", async () => {
    await render(
      <Screen
        events={[timed("late", "Atelier de l'après-midi", PAST_DAY, 15)]}
        day={PAST_DAY}
      />,
    );
    const { scroller } = await openWeek("Week");
    const row = scroller.querySelector<HTMLElement>("[data-all-day-row]")!;

    await expect
      .element(page.getByText("Atelier de l'après-midi"))
      .toBeVisible();
    expect(row.textContent).toContain("All day");
    const chip = page
      .getByText("Atelier de l'après-midi")
      .element()
      .closest("li")!;
    expect(rect(chip).top).toBeGreaterThanOrEqual(rect(row).bottom - 1);
  });
});

describe("Week grid scroll position and short events", () => {
  beforeEach(async () => {
    await page.viewport(1440, 900);
  });

  it("opens on an early event instead of cutting it off when the week holds today", async () => {
    await render(
      <Screen
        events={[timed("early", "Comité de pilotage", today, 3)]}
        day={today}
      />,
    );
    const { scroller } = await openWeek("Week");
    const chip = page.getByText("Comité de pilotage").element().closest("li")!;

    await vi.waitFor(() => {
      expect(rect(chip).top).toBeGreaterThanOrEqual(
        scroller.getBoundingClientRect().top,
      );
    });
    expect(scroller.scrollTop).toBeCloseTo(2.5 * HOUR_PX, -1);
  });

  it("keeps a 30 minute event readable on one line with its title inside the block", async () => {
    await render(
      <Screen
        events={[
          {
            ...timed("short", "Appel fournisseur", PAST_DAY, 13),
            duration: "PT30M",
          },
        ]}
        day={PAST_DAY}
      />,
    );
    await openWeek("Week");
    const title = page.getByText("Appel fournisseur").element();
    const chip = title.closest("li")!;

    await vi.waitFor(() => {
      expect(rect(chip).height).toBeGreaterThanOrEqual(24);
    });
    expect(rect(title).bottom).toBeLessThanOrEqual(rect(chip).bottom + 1);
    expect(rect(title).right).toBeLessThanOrEqual(rect(chip).right + 1);
  });
});
