import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper, buildDeal } from "@/test/StoryWrapper";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";

import { DealAppointments } from "./DealAppointments";
import {
  CalendarApiContext,
  type CalendarApi,
} from "../calendar/views/calendarApi";
import type {
  Appointment,
  AppointmentsApi,
} from "../calendar/editor/appointmentsApi";

const base: Appointment = {
  uid: "u1@crm",
  accountId: "acc-a",
  contactId: null,
  dealId: 3,
  title: "Présentation du devis",
  start: "2026-12-10T09:00:00Z",
  end: "2026-12-10T10:00:00Z",
  location: null,
  description: null,
  status: "confirmed",
  organizer: "a@example.test",
  participants: [],
};

const calendarWith = (accounts: { accountId: string; email: string }[]) =>
  ({ listAccounts: vi.fn(async () => accounts) }) as unknown as CalendarApi;

const appointmentsWith = (items: Appointment[]) =>
  ({ list: vi.fn(async () => items) }) as unknown as AppointmentsApi;

const view = (calendar: CalendarApi, api: AppointmentsApi) =>
  render(
    <StoryWrapper
      i18nProvider={frenchProvider}
      data={{ deals: [buildDeal({ id: 3, name: "Refonte site" })] }}
    >
      <CalendarApiContext.Provider value={calendar}>
        <DealAppointments dealId={3} api={api} />
      </CalendarApiContext.Provider>
    </StoryWrapper>,
  );

describe("DealAppointments", () => {
  it("lists the events linked to the deal, the cancelled one marked", async () => {
    const api = appointmentsWith([
      {
        ...base,
        uid: "u2@crm",
        title: "Bilan",
        start: "2026-12-20T09:00:00Z",
        status: "cancelled",
      },
      base,
    ]);
    const screen = await view(
      calendarWith([{ accountId: "acc-a", email: "a@example.test" }]),
      api,
    );

    await expect
      .element(screen.getByText("Présentation du devis"))
      .toBeVisible();
    await expect.element(screen.getByText("Bilan")).toBeVisible();
    await expect.element(screen.getByText("annulé")).toBeVisible();
    expect(api.list).toHaveBeenCalledWith("acc-a", { dealId: 3 });
  });

  it("says when the deal has no event", async () => {
    const screen = await view(
      calendarWith([{ accountId: "acc-a", email: "a@example.test" }]),
      appointmentsWith([]),
    );

    await expect
      .element(screen.getByText("Aucun événement pour cette affaire."))
      .toBeVisible();
  });

  it("opens the new event form already linked to the deal", async () => {
    await view(
      calendarWith([{ accountId: "acc-a", email: "a@example.test" }]),
      appointmentsWith([]),
    );

    await page.getByRole("button", { name: "Nouvel événement" }).click();

    await expect
      .element(page.getByRole("dialog", { name: "Nouvel événement" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("combobox", { name: "Affaire" }))
      .toHaveTextContent("Refonte site");
  });

  it("draws nothing when the user has no calendar account", async () => {
    const screen = await view(calendarWith([]), appointmentsWith([]));

    await expect
      .element(screen.getByText("Événements"))
      .not.toBeInTheDocument();
  });
});
