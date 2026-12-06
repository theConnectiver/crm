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

const chooseZone = async (label: string) => {
  await page.getByRole("combobox", { name: "Time zone" }).click();
  await page.getByRole("option", { name: label, exact: true }).click();
};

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

    await page.getByRole("button", { name: "Work", exact: true }).click();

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
    await chooseZone("UTC");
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

    await chooseZone("Tokyo (UTC+9)");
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
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect
      .element(screen.getByRole("heading", { name: "January 2027" }))
      .toBeVisible();
    // The January grid starts on 28 December: that day's events stay, the 1st's go.
    await expect.element(screen.getByText("Event 027")).toBeInTheDocument();
    await expect.element(screen.getByText("Event 000")).not.toBeInTheDocument();
  });

  it("shows the error state with a Retry action when the calendar cannot be loaded", async () => {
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
    await expect.element(screen.getByRole("alert")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Try again", exact: true }))
      .toBeVisible();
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

  it("marks the focused calendar pill with one outline on the pill itself", async () => {
    const screen = await render(<Screen />);
    await expect.element(screen.getByText("Event 000")).toBeInTheDocument();
    const pill = page
      .getByRole("button", { name: "Work", exact: true })
      .element();
    for (let i = 0; i < 40 && document.activeElement !== pill; i++)
      await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(pill);
    expect(getComputedStyle(pill).outlineWidth).toBe("2px");
    expect(getComputedStyle(pill).outlineStyle).not.toBe("none");
    expect(getComputedStyle(pill.parentElement!).boxShadow).toBe("none");
  });
});

describe("Calendar account and phone layout", () => {
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it("opens the signed-in super-admin's own account, not the first one listed", async () => {
    const asked: string[] = [];
    const api: CalendarApi = {
      ...fakeApi(),
      listAccounts: async () => [
        { accountId: "acc-a", email: "a@example.test" },
        { accountId: "acc-root", email: "root@example.test" },
      ],
      listEventsBefore: async (accountId) => {
        asked.push(accountId);
        return [];
      },
    };
    await render(
      <StoryWrapper
        authProvider={{
          getIdentity: async () => ({
            id: "root@example.test",
            fullName: "root@example.test",
          }),
        }}
      >
        <CalendarApiContext.Provider value={api}>
          <CalendarModule initialDay="2026-12-10" />
        </CalendarApiContext.Provider>
      </StoryWrapper>,
    );

    await expect
      .element(page.getByRole("combobox", { name: "Account" }))
      .toHaveValue("acc-root");
    await expect
      .element(page.getByRole("combobox", { name: "Account" }))
      .toHaveDisplayValue("root@example.test");
    expect(asked).not.toContain("acc-a");
    expect(asked).toContain("acc-root");
  });

  it("offers every account the server lists, including a mailbox with no CRM user", async () => {
    const api: CalendarApi = {
      ...fakeApi(),
      listAccounts: async () => [
        { accountId: "acc-root", email: "root@example.test" },
        { accountId: "acc-contact", email: "contact@example.test" },
      ],
    };
    await render(
      <StoryWrapper
        authProvider={{
          getIdentity: async () => ({
            id: "root@example.test",
            fullName: "root@example.test",
          }),
        }}
      >
        <CalendarApiContext.Provider value={api}>
          <CalendarModule initialDay="2026-12-10" />
        </CalendarApiContext.Provider>
      </StoryWrapper>,
    );

    await expect
      .element(
        page
          .getByRole("combobox", { name: "Account" })
          .getByRole("option", { name: "contact@example.test" }),
      )
      .toBeInTheDocument();
  });

  for (const [width, height] of [
    [390, 844],
    [360, 780],
  ]) {
    it(`fits the month grid in ${width} px: seven days, no page scroll, 44 px targets`, async () => {
      await page.viewport(width, height);
      const screen = await render(<Screen />);
      await expect.element(screen.getByText("Event 000")).toBeInTheDocument();

      const root = document.documentElement;
      expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
      const grid = document.querySelector<HTMLElement>(
        "ol.grid:not([aria-hidden])",
      )!;
      expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth);
      const first = grid.children[0].getBoundingClientRect();
      const seventh = grid.children[6].getBoundingClientRect();
      expect(seventh.right).toBeLessThanOrEqual(width);
      expect(first.top).toBe(seventh.top);

      const small = [
        ...document.querySelectorAll<HTMLElement>("button, a[href]"),
      ]
        .filter((el) => el.getBoundingClientRect().width > 0)
        .map(
          (el) =>
            [
              el.getAttribute("aria-label") ?? el.textContent,
              el.getBoundingClientRect(),
            ] as const,
        )
        .filter(([, r]) => r.width < 44 || r.height < 44)
        .map(
          ([name, r]) =>
            `${name} ${Math.round(r.width)}x${Math.round(r.height)}`,
        );
      expect(small).toEqual([]);
    });
  }

  it("keeps the 44 px day buttons in the week header on a phone", async () => {
    await page.viewport(360, 780);
    const screen = await render(<Screen />);
    await chooseView("Week");
    await expect
      .element(screen.getByText("Weekly sync").first())
      .toBeInTheDocument();
    const buttons = page.getByRole("button", { name: /^Open / }).elements();
    expect(buttons).toHaveLength(7);
    for (const button of buttons) {
      const r = button.getBoundingClientRect();
      expect([r.width >= 44, r.height >= 44]).toEqual([true, true]);
    }
  });

  it("names a day button with its number of events", async () => {
    const screen = await render(<Screen />);
    await expect
      .element(screen.getByText("Night release").first())
      .toBeInTheDocument();
    const busy = page.getByRole("button", {
      name: /^Open Thursday, December 10, 2026, \d+ events$/,
    });
    await expect.element(busy).toBeVisible();
    // a day without event keeps the plain name
    await expect
      .element(
        page.getByRole("button", { name: "Open Tuesday, December 29, 2026" }),
      )
      .toBeInTheDocument();
  });

  it("keeps the events of the days outside the month at full contrast", async () => {
    const screen = await render(<Screen />);
    await expect
      .element(screen.getByText("Night release").first())
      .toBeInTheDocument();
    const outside = page.getByRole("button", {
      name: /^Open Monday, November 30, 2026/,
    });
    await expect.element(outside).toBeInTheDocument();
    const cell = outside.element().closest("li") as HTMLElement;
    expect(getComputedStyle(cell).opacity).toBe("1");
    expect(getComputedStyle(outside.element()).color).not.toBe(
      getComputedStyle(
        page
          .getByRole("button", { name: /^Open Thursday, December 10, 2026/ })
          .element(),
      ).color,
    );
  });

  it("shows how many events lie beyond the four dots on a phone", async () => {
    await page.viewport(390, 844);
    await render(<Screen />);
    const day = page.getByRole("button", {
      name: /^Open Thursday, December 10, 2026/,
    });
    await expect.element(day).toBeInTheDocument();
    const dots = day
      .element()
      .closest("li")!
      .querySelector("span[aria-hidden]")!;
    const count = Number(
      /Open .*, (\d+) events?/.exec(
        day.element().getAttribute("aria-label")!,
      )![1],
    );
    if (count > 4) {
      expect(dots.textContent).toBe(`+${count - 4}`);
    }
    expect(dots.querySelectorAll("span.rounded-full").length).toBe(
      Math.min(4, count),
    );
  });

  it("gives each overlapping event of the week view room to be read", async () => {
    await page.viewport(390, 844);
    const crowded: CalendarEvent[] = ["A", "B", "C"].map((name, i) => ({
      id: `c${i}`,
      title: `Point hebdomadaire ${name}`,
      start: "2026-12-10T09:00:00",
      duration: "PT1H",
      timeZone: "UTC",
      calendarIds: { personal: true },
    }));
    const screen = await render(
      <StoryWrapper>
        <CalendarApiContext.Provider
          value={{
            listAccounts: async () => [
              { accountId: "acc-a", email: "a@example.test" },
            ],
            listCalendars: async () => calendars,
            listEventsBefore: async () => crowded,
          }}
        >
          <CalendarModule initialDay="2026-12-10" />
        </CalendarApiContext.Provider>
      </StoryWrapper>,
    );
    await chooseView("Week");
    await expect
      .element(screen.getByText("Point hebdomadaire A"))
      .toBeInTheDocument();
    for (const name of ["A", "B", "C"]) {
      const chip = screen
        .getByText(`Point hebdomadaire ${name}`)
        .element()
        .closest("li") as HTMLElement;
      expect(chip.getBoundingClientRect().width).toBeGreaterThanOrEqual(100);
      // the whole title is on screen, wrapped, not cut
      expect(chip.scrollHeight).toBeLessThanOrEqual(chip.clientHeight);
    }
    const root = document.documentElement;
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  });
});
