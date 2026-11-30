import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import {
  CalendarApiContext,
  type CalendarApi,
  type CalendarInfo,
} from "./calendarApi";
import { CalendarModule } from "./CalendarModule";
import type { CalendarEvent } from "./recurrence";

const calendars: CalendarInfo[] = [
  { id: "personal", name: "Personal" },
  { id: "work", name: "Work" },
];

const pad = (n: number, size = 2) => String(n).padStart(size, "0");

/** 200 events in December 2026, half in each calendar, plus a weekly series and a UTC night event. */
const events: CalendarEvent[] = [
  ...Array.from({ length: 200 }, (_, i) => ({
    id: `e${i}`,
    title: `Event ${pad(i, 3)}`,
    start: `2026-12-${pad(1 + (i % 28))}T${pad(8 + (i % 10))}:00:00`,
    duration: "PT30M",
    timeZone: "UTC",
    calendarIds: { [i % 2 === 0 ? "personal" : "work"]: true },
  })),
  {
    id: "weekly",
    title: "Weekly sync",
    start: "2026-11-02T14:00:00",
    duration: "PT1H",
    timeZone: "UTC",
    calendarIds: { work: true },
    recurrenceRules: [{ frequency: "weekly" }],
  },
  {
    id: "late",
    title: "Night release",
    start: "2026-12-10T23:30:00",
    duration: "PT1H",
    timeZone: "UTC",
    calendarIds: { personal: true },
  },
];

const fakeApi = (): CalendarApi => ({
  listAccounts: async () => [{ accountId: "acc-a", email: "a@example.test" }],
  listCalendars: async () => calendars,
  listEventsBefore: async () => events,
});

const Screen = () => (
  <StoryWrapper>
    <CalendarApiContext.Provider value={fakeApi()}>
      <CalendarModule initialDay="2026-12-10" />
    </CalendarApiContext.Provider>
  </StoryWrapper>
);

const eventCount = (screen: Awaited<ReturnType<typeof render>>) =>
  screen.getByText(/Event \d{3}/).elements().length;

const chooseView = (name: string) =>
  page.getByRole("button", { name, exact: true }).click();

describe("Calendar views", () => {
  it("shows the 200 fixture events in the month view", async () => {
    const screen = await render(<Screen />);
    await expect.element(screen.getByText("Event 000")).toBeInTheDocument();
    expect(eventCount(screen)).toBe(200);
  });

  it("shows the 200 fixture events in the list view, grouped by day", async () => {
    const screen = await render(<Screen />);
    await chooseView("List");
    await expect
      .element(
        screen.getByRole("heading", { name: "Thursday, December 10, 2026" }),
      )
      .toBeVisible();
    expect(eventCount(screen)).toBe(200);
  });

  it("hides the events of a calendar when its toggle is cleared", async () => {
    const screen = await render(<Screen />);
    await expect.element(screen.getByText("Event 001")).toBeInTheDocument();

    await page.getByRole("checkbox", { name: "Work" }).click();

    await expect.element(screen.getByText("Event 001")).not.toBeInTheDocument();
    expect(eventCount(screen)).toBe(100);
    await expect
      .element(screen.getByText("Weekly sync").first())
      .not.toBeInTheDocument();
  });

  it("shows a recurring event on each of its occurrences", async () => {
    const screen = await render(<Screen />);
    await chooseView("List");
    await expect.element(screen.getByText("Weekly sync").first()).toBeVisible();
    // Mondays of December 2026: the 7th, 14th, 21st and 28th.
    expect(screen.getByText("Weekly sync").elements()).toHaveLength(4);
  });

  it("shifts the display when the time zone changes", async () => {
    const screen = await render(<Screen />);
    await chooseView("List");
    const zone = page.getByLabelText("Time zone");

    await zone.selectOptions("UTC");
    await expect
      .element(
        screen
          .getByRole("region", { name: "Thursday, December 10, 2026" })
          .getByText("Night release"),
      )
      .toBeVisible();
    await expect
      .element(
        screen
          .getByRole("region", { name: "Thursday, December 10, 2026" })
          .getByText("23:30 - 00:30"),
      )
      .toBeVisible();

    await zone.selectOptions("Asia/Tokyo");
    const friday = screen.getByRole("region", {
      name: "Friday, December 11, 2026",
    });
    await expect.element(friday.getByText("Night release")).toBeVisible();
    await expect.element(friday.getByText("08:30 - 09:30")).toBeVisible();
  });

  it("places events on the hour grid in the week and day views", async () => {
    const screen = await render(<Screen />);
    await chooseView("Week");
    await expect
      .element(screen.getByText("Weekly sync").first())
      .toBeInTheDocument();

    await chooseView("Day");
    const day = screen.getByRole("list", {
      name: "Thursday, December 10, 2026",
    });
    await expect.element(day.getByText("Night release")).toBeVisible();
    await expect.element(day.getByText("Event 009")).toBeVisible();
  });

  it("moves between periods with the previous and next buttons", async () => {
    const screen = await render(<Screen />);
    await expect
      .element(screen.getByRole("heading", { name: "December 2026" }))
      .toBeVisible();
    await page.getByRole("button", { name: "Next" }).click();
    await expect
      .element(screen.getByRole("heading", { name: "January 2027" }))
      .toBeVisible();
    // The January grid starts on 28 December: that day's events stay, the 1st's go.
    await expect.element(screen.getByText("Event 027")).toBeInTheDocument();
    await expect.element(screen.getByText("Event 000")).not.toBeInTheDocument();
  });

  it("says so when the calendar cannot be loaded", async () => {
    const api = {
      ...fakeApi(),
      listEventsBefore: async () => Promise.reject(new Error("down")),
    };
    const screen = await render(
      <StoryWrapper>
        <CalendarApiContext.Provider value={api}>
          <CalendarModule initialDay="2026-12-10" />
        </CalendarApiContext.Provider>
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Calendar unavailable");
  });

  it("lets a busy day cell grow instead of scrolling inside itself", async () => {
    const screen = await render(<Screen />);
    await expect.element(screen.getByText("Event 009")).toBeInTheDocument();
    const cell = screen
      .getByText("Event 009")
      .element()
      .closest("li > ul")!.parentElement!;
    expect(getComputedStyle(cell).overflowY).toBe("visible");
    expect(cell.scrollHeight).toBeLessThanOrEqual(cell.clientHeight + 1);
  });

  it("marks the focused checkbox and select without a second frame", async () => {
    const screen = await render(<Screen />);
    await expect.element(screen.getByText("Event 000")).toBeInTheDocument();
    const checkbox = page.getByRole("checkbox", { name: "Work" }).element();
    for (let i = 0; i < 20 && document.activeElement !== checkbox; i++)
      await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(checkbox);
    const label = checkbox.closest("label")!;
    expect(getComputedStyle(label).textDecorationLine).toBe("underline");
    expect(getComputedStyle(checkbox).outlineStyle).toBe("none");
    expect(getComputedStyle(label).boxShadow).toBe("none");
  });
});
