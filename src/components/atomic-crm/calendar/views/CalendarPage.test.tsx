import { render } from "vitest-browser-react";
import { expect, describe, it } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import {
  CalendarApiContext,
  type CalendarApi,
  type CalendarInfo,
} from "./calendarApi";
import { CalendarPage } from "./CalendarPage";
import type { CalendarEvent } from "./recurrence";

const calendars: CalendarInfo[] = [{ id: "personal", name: "Personal" }];
const events: CalendarEvent[] = [
  {
    id: "found-1",
    title: "Quarterly review",
    start: "2026-12-10T09:00:00",
    duration: "PT1H",
    timeZone: "UTC",
    calendarIds: { personal: true },
  },
];
const api: CalendarApi = {
  listAccounts: async () => [{ accountId: "acc-a", email: "a@example.test" }],
  listCalendars: async () => calendars,
  listEventsBefore: async () => events,
};

// The test wrapper renders its children as the dashboard, at "/".
const Screen = ({ url }: { url: string }) => (
  <StoryWrapper initialEntries={[url]}>
    <CalendarApiContext.Provider value={api}>
      <CalendarPage />
    </CalendarApiContext.Provider>
  </StoryWrapper>
);

const monthOf = (day: string) =>
  new Intl.DateTimeFormat("en", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(Date.parse(`${day}T00:00:00Z`));

describe("CalendarPage ?date= and ?event=", () => {
  it("opens on the given real day", async () => {
    const screen = await render(<Screen url="/?date=2026-07-15" />);
    await expect
      .element(screen.getByRole("heading", { name: "July 2026" }))
      .toBeVisible();
  });

  it.each(["2026-99-99", "2026-02-30", "2026-13-01", "junk"])(
    "falls back to today for %s",
    async (junk) => {
      const today = new Date().toISOString().slice(0, 10);
      const screen = await render(<Screen url={`/?date=${junk}`} />);
      await expect
        .element(screen.getByRole("heading", { name: monthOf(today) }))
        .toBeVisible();
    },
  );

  it("focuses the searched-for event on its day", async () => {
    const screen = await render(
      <Screen url="/?date=2026-12-10&event=found-1" />,
    );
    const found = screen.getByText("Quarterly review");
    await expect.element(found).toBeVisible();
    await expect
      .poll(() => document.activeElement?.textContent ?? "")
      .toContain("Quarterly review");
  });

  it("ignores an unknown event id", async () => {
    const screen = await render(<Screen url="/?date=2026-12-10&event=nope" />);
    await expect
      .element(
        screen.getByRole("heading", { name: "Thursday, December 10, 2026" }),
      )
      .toBeVisible();
    expect(document.querySelector("[data-found-event]")).toBeNull();
  });
});
