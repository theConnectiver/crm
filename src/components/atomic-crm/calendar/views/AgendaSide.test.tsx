import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { vi } from "vitest";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";
import { StoryWrapper } from "@/test/StoryWrapper";
import { InvitationsApiContext } from "../invitations/invitationsApi";
import {
  CalendarApiContext,
  type CalendarApi,
  type CalendarInfo,
} from "./calendarApi";
import { CalendarModule } from "./CalendarModule";
import type { CalendarEvent } from "./recurrence";

// UI-51: the side column (mini-month, coloured pills, selects), the header
// counter, the error state with retry and the skeletons.

const calendars: CalendarInfo[] = [
  { id: "personal", name: "Personal" },
  { id: "work", name: "Work" },
];

const standup: CalendarEvent = {
  id: "s1",
  title: "Standup",
  start: "2026-12-10T09:00:00",
  duration: "PT30M",
  timeZone: "UTC",
  calendarIds: { personal: true },
};

const invitation: CalendarEvent = {
  id: "i1",
  title: "Review i1",
  start: "2099-01-05T11:00:00",
  duration: "PT1H",
  timeZone: "UTC",
  calendarIds: { personal: true },
  participants: {
    o: { name: "Olga", email: "olga@example.test", roles: { owner: true } },
    me: { email: "a@example.test", participationStatus: "needs-action" },
  },
};

const apiWith = (over: Partial<CalendarApi> = {}): CalendarApi => ({
  listAccounts: async () => [{ accountId: "acc-a", email: "a@example.test" }],
  listCalendars: async () => calendars,
  listEventsBefore: async () => [standup],
  ...over,
});

const Screen = ({
  api = apiWith(),
  french = false,
}: {
  api?: CalendarApi;
  french?: boolean;
}) => (
  <StoryWrapper {...(french ? { i18nProvider: frenchProvider } : {})}>
    <CalendarApiContext.Provider value={api}>
      <InvitationsApiContext.Provider value={{ answer: vi.fn() }}>
        {/* the 16 px of padding the real <main> puts around the page on a phone */}
        <div className="p-4">
          <CalendarModule initialDay="2026-12-10" />
        </div>
      </InvitationsApiContext.Provider>
    </CalendarApiContext.Provider>
  </StoryWrapper>
);

const pill = (name: string) => page.getByRole("button", { name, exact: true });

describe("Agenda side column: mini-month", () => {
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it("opens the day picked in the mini-month in the day view", async () => {
    const screen = await render(<Screen />);
    await page.getByRole("button", { name: "Day", exact: true }).click();

    await pill("Friday, December 11, 2026").click();

    await expect
      .element(
        screen.getByRole("heading", { name: "Friday, December 11, 2026" }),
      )
      .toBeVisible();
  });

  it("moves the agenda by a month with the mini-month arrows", async () => {
    const screen = await render(<Screen />);
    await expect
      .element(screen.getByRole("heading", { name: "December 2026" }))
      .toBeVisible();

    await pill("Next month").click();

    await expect
      .element(screen.getByRole("heading", { name: "January 2027" }))
      .toBeVisible();
    await expect.element(pill("Friday, January 1, 2027")).toBeVisible();
  });
});

describe("Agenda side column: calendar pills and selects", () => {
  it("toggles a calendar with its pill and keeps the outline on the pill", async () => {
    await render(<Screen />);
    const work = pill("Work");
    await expect.element(work).toHaveAttribute("aria-pressed", "true");

    await work.click();

    await expect.element(work).toHaveAttribute("aria-pressed", "false");
    await userEvent.tab({ shift: true });
    const element = work.element();
    for (let i = 0; i < 40 && document.activeElement !== element; i++)
      await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(element);
    expect(getComputedStyle(element).outlineStyle).not.toBe("none");
    expect(getComputedStyle(element).outlineWidth).toBe("2px");
  });

  it("names the calendars in French and never by an address", async () => {
    await render(
      <Screen
        french
        api={apiWith({
          listCalendars: async () => [
            { id: "p", name: "Stalwart Calendar (a@example.test)" },
            { id: "w", name: "Work" },
          ],
        })}
      />,
    );

    await expect.element(pill("Personnel")).toBeVisible();
    await expect.element(pill("Travail")).toBeVisible();
    const side = page.getByRole("complementary").element();
    expect(side.textContent).not.toContain("@");
    expect(side.textContent).not.toContain("Stalwart");
  });

  it("draws the time zone choice without a native select and applies it", async () => {
    await render(<Screen />);
    const zone = page.getByRole("combobox", { name: "Time zone" });
    await expect.element(zone).toBeVisible();
    expect(document.querySelector("select")).toBeNull();
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();

    await zone.click();
    await page.getByRole("option", { name: "Tokyo (UTC+9)" }).click();

    await expect.element(zone).toHaveTextContent("Tokyo (UTC+9)");
  });
});

describe("Agenda header: invitations counter", () => {
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it("shows the pending count in the header and brings the panel into view", async () => {
    await page.viewport(390, 844);
    await render(
      <Screen
        api={apiWith({ listEventsBefore: async () => [standup, invitation] })}
      />,
    );
    const counter = pill("1 pending invitation");
    await expect.element(counter).toBeVisible();

    await counter.click();

    const heading = page
      .getByRole("heading", { name: "Pending invitations" })
      .element();
    await vi.waitFor(() => {
      const box = heading.getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
    });
  });

  it("shows no counter when no invitation is pending", async () => {
    await render(<Screen />);
    await expect.element(pill("Work")).toBeVisible();

    expect(
      page.getByRole("button", { name: /pending invitation/ }).elements(),
    ).toHaveLength(0);
  });
});

describe("Agenda load states", () => {
  it("shows skeletons while the agenda loads", async () => {
    await render(
      <Screen
        api={apiWith({ listEventsBefore: () => new Promise(() => undefined) })}
      />,
    );

    const status = page.getByRole("status");
    await expect.element(status).toHaveTextContent("Loading the calendar");
    expect(
      document.querySelectorAll('[data-slot="agenda-skeleton"] [data-row]'),
    ).toHaveLength(6);
    expect(page.getByRole("button", { name: "Work" }).elements()).toHaveLength(
      0,
    );
  });

  it("says the load failed and reloads the agenda on Retry", async () => {
    let calls = 0;
    await render(
      <Screen
        api={apiWith({
          listEventsBefore: async () => {
            calls += 1;
            if (calls === 1) throw new Error("down");
            return [standup];
          },
        })}
      />,
    );
    await expect.element(page.getByRole("alert")).toBeVisible();

    await page.getByRole("button", { name: "Try again", exact: true }).click();

    await expect.element(page.getByText("Standup")).toBeVisible();
    expect(page.getByRole("alert").elements()).toHaveLength(0);
  });
});

describe.each([360, 390, 430])("Agenda side column at %i px", (width) => {
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it("keeps every target at 44 px and nothing scrolls sideways", async () => {
    await page.viewport(width, 800);
    await render(
      <Screen
        api={apiWith({ listEventsBefore: async () => [standup, invitation] })}
      />,
    );
    await expect.element(pill("Work")).toBeVisible();
    await expect.element(pill("1 pending invitation")).toBeVisible();

    const root = document.documentElement;
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
    const small = [
      ...document.querySelectorAll<HTMLElement>(
        "button, a[href], [role='combobox']",
      ),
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
        ([name, r]) => `${name} ${Math.round(r.width)}x${Math.round(r.height)}`,
      );
    expect(small).toEqual([]);
  });
});
