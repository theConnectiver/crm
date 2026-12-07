import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import { CalendarApiContext, type CalendarApi } from "./calendarApi";
import { CalendarModule } from "./CalendarModule";
import type { CalendarEvent } from "./recurrence";

const standup: CalendarEvent = {
  id: "e1",
  title: "Point equipe",
  start: "2026-12-10T09:00:00",
  duration: "PT1H",
  timeZone: "UTC",
  calendarIds: { personal: true },
};

const Screen = ({ events }: { events: CalendarEvent[] }) => {
  const api: CalendarApi = {
    listAccounts: async () => [{ accountId: "a", email: "camille@exemple.fr" }],
    listCalendars: async () => [{ id: "personal", name: "Personal" }],
    listEventsBefore: async () => events,
  };
  return (
    <StoryWrapper>
      <CalendarApiContext.Provider value={api}>
        <CalendarModule initialDay="2026-12-10" />
      </CalendarApiContext.Provider>
    </StoryWrapper>
  );
};

describe("Agenda list view states", () => {
  it("invites to create the first event when the month is empty", async () => {
    await render(<Screen events={[]} />);
    await page.getByRole("button", { name: "List", exact: true }).click();

    await expect
      .element(page.getByRole("status").getByText(/no events/i))
      .toBeVisible();
    await page
      .getByRole("status")
      .getByRole("button", { name: /new event/i })
      .click();
    await expect.element(page.getByRole("dialog")).toBeVisible();
  });

  it("lists an event under its day with its time range", async () => {
    await render(<Screen events={[standup]} />);
    await page.getByRole("button", { name: "List", exact: true }).click();

    const day = page.getByRole("region", { name: /december 10, 2026/i });
    await expect.element(day.getByText("Point equipe")).toBeVisible();
    await expect.element(day.getByText("09:00 - 10:00")).toBeVisible();
  });
});
