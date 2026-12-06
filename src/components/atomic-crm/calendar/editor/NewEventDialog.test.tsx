import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";

import { NewEventDialog } from "./NewEventDialog";
import type { AppointmentsApi } from "./appointmentsApi";
import { CalendarApiContext, type CalendarApi } from "../views/calendarApi";

const calendarApi = {
  listCalendars: vi.fn(async () => [{ id: "cal-1", name: "Personal" }]),
} as unknown as CalendarApi;

const open = () =>
  render(
    <StoryWrapper i18nProvider={frenchProvider}>
      <CalendarApiContext.Provider value={calendarApi}>
        <NewEventDialog
          accountId="acc-a"
          open
          onOpenChange={() => {}}
          onSaved={() => {}}
          api={{} as AppointmentsApi}
        />
      </CalendarApiContext.Provider>
    </StoryWrapper>,
  );

const sheet = () =>
  page.getByRole("dialog", { name: "Nouvel événement" }).element();

afterEach(async () => {
  await page.viewport(1280, 800);
});

describe("NewEventDialog", () => {
  it.each([360, 390, 430])(
    "opens as a bottom sheet that fits the screen at %i px, with 44 px controls",
    async (width) => {
      await page.viewport(width, 800);
      await open();

      await expect
        .element(page.getByRole("dialog", { name: "Nouvel événement" }))
        .toBeVisible();
      await vi.waitFor(() => {
        const box = sheet().getBoundingClientRect();
        expect(Math.round(box.bottom)).toBe(window.innerHeight);
        expect(Math.round(box.width)).toBe(window.innerWidth);
        expect(box.top).toBeGreaterThan(0);
      });
      for (const control of [
        page.getByRole("button", { name: "Début", exact: true }),
        page.getByRole("button", { name: "Fin", exact: true }),
        page.getByRole("combobox", { name: "Fuseau horaire", exact: true }),
        page.getByRole("combobox", { name: "Agenda", exact: true }),
      ]) {
        expect(
          control.element().getBoundingClientRect().height,
        ).toBeGreaterThanOrEqual(44);
      }
      expect(
        document.documentElement.scrollWidth - window.innerWidth,
      ).toBeLessThanOrEqual(0);
    },
  );

  it("opens as a side sheet of 560 px at most on a computer", async () => {
    await page.viewport(1280, 800);
    await open();

    await expect
      .element(page.getByRole("dialog", { name: "Nouvel événement" }))
      .toBeVisible();
    await vi.waitFor(() => {
      const box = sheet().getBoundingClientRect();
      expect(Math.round(box.right)).toBe(window.innerWidth);
      expect(box.width).toBeLessThanOrEqual(560);
    });
  });
});
