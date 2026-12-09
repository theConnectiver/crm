import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { I18nContextProvider } from "ra-core";

import { testI18nProvider } from "../../providers/commons/i18nProvider";
import { BookingLinkPanel } from "./BookingLinkPanel";
import type { BookingLinkApi, BookingLinkStatus } from "./bookingApi";

const memoryApi = () => {
  let status: BookingLinkStatus = {
    active: false,
    title: null,
    durationMinutes: null,
    createdAt: null,
  };
  const created: { title: string; durationMinutes: number }[] = [];
  const api: BookingLinkApi = {
    account: async () => ({ accountId: "acc-a" }),
    status: async () => status,
    create: async (_id, settings) => {
      created.push(settings);
      status = { active: true, ...settings, createdAt: "2026-12-01T10:00:00Z" };
      return { path: "/book/bk_secret", createdAt: status.createdAt! };
    },
    revoke: async () => {
      status = {
        active: false,
        title: null,
        durationMinutes: null,
        createdAt: null,
      };
    },
  };
  return { api, created };
};

const renderPanel = (api: BookingLinkApi) =>
  render(
    <I18nContextProvider value={testI18nProvider}>
      <BookingLinkPanel api={api} origin="https://crm.example.test" />
    </I18nContextProvider>,
  );

describe("booking link panel", () => {
  it("shows the full link once after creation and lets the owner revoke it", async () => {
    const { api, created } = memoryApi();
    const screen = await renderPanel(api);
    await expect.element(screen.getByText("No active link.")).toBeVisible();

    await screen
      .getByRole("button", { name: "Create the booking link" })
      .click();

    await expect
      .element(screen.getByTestId("booking-link"))
      .toHaveTextContent("https://crm.example.test/book/bk_secret");
    expect(created).toEqual([{ title: "Appointment", durationMinutes: 30 }]);
    await expect.element(page.getByText(/A link is active/)).toBeVisible();

    await screen
      .getByRole("button", { name: "Revoke the booking link" })
      .click();

    await expect.element(screen.getByText("No active link.")).toBeVisible();
    await expect
      .element(screen.getByTestId("booking-link"))
      .not.toBeInTheDocument();
  });

  it("sends the name and duration the owner chose", async () => {
    const { api, created } = memoryApi();
    const screen = await renderPanel(api);
    await screen.getByLabelText("Name shown to visitors").fill("Intro call");
    await screen.getByRole("combobox").selectOptions("45");

    await screen
      .getByRole("button", { name: "Create the booking link" })
      .click();

    await expect.element(screen.getByTestId("booking-link")).toBeVisible();
    expect(created).toEqual([{ title: "Intro call", durationMinutes: 45 }]);
  });
});
