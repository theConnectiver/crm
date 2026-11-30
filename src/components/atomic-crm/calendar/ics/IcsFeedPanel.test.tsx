import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { I18nContextProvider } from "ra-core";

import { testI18nProvider } from "../../providers/commons/i18nProvider";
import { IcsFeedPanel } from "./IcsFeedPanel";
import type { FeedStatus, IcsFeedApi } from "./icsFeedApi";

// An in-memory stand-in for the server: the page is tested through what it shows.
const memoryApi = (initial: FeedStatus["active"] = false) => {
  let status: FeedStatus = {
    active: initial,
    createdAt: initial ? "2026-11-01T10:00:00Z" : null,
    lastUsedAt: null,
  };
  let n = 0;
  const api: IcsFeedApi = {
    account: async () => ({ accountId: "acc-a" }),
    status: async () => status,
    create: async () => {
      n += 1;
      status = {
        active: true,
        createdAt: "2026-11-30T10:00:00Z",
        lastUsedAt: null,
      };
      return {
        path: `/api/feeds/ics/ics_secret${n}/calendar.ics`,
        createdAt: status.createdAt!,
      };
    },
    revoke: async () => {
      status = { active: false, createdAt: null, lastUsedAt: null };
    },
  };
  return api;
};

const renderPage = (api: IcsFeedApi) =>
  render(
    <I18nContextProvider value={testI18nProvider}>
      <IcsFeedPanel api={api} origin="https://crm.example.test" />
    </I18nContextProvider>,
  );

describe("calendar subscription page", () => {
  it("offers to create a link when none is active, and shows the full URL once after creation", async () => {
    const screen = await renderPage(memoryApi());
    await expect.element(screen.getByText("No active link.")).toBeVisible();

    await page
      .getByRole("button", { name: "Create the subscription link" })
      .click();

    await expect
      .element(
        screen.getByText(
          "https://crm.example.test/api/feeds/ics/ics_secret1/calendar.ics",
        ),
      )
      .toBeVisible();
    await expect
      .element(screen.getByText("Copy it now", { exact: false }))
      .toBeVisible();
    await expect
      .element(screen.getByText("A link is active", { exact: false }))
      .toBeVisible();
  });

  it("warns under the URL that anyone with it can read the whole calendar, private appointments included", async () => {
    const screen = await renderPage(memoryApi());
    await page
      .getByRole("button", { name: "Create the subscription link" })
      .click();
    await expect.element(screen.getByTestId("ics-link")).toBeVisible();

    await expect
      .element(
        screen.getByText(
          "Anyone who has this link can see your whole calendar, including private appointments. Do not share it.",
        ),
      )
      .toBeVisible();
  });

  it("revokes the link with one click and drops the URL from the screen", async () => {
    const screen = await renderPage(memoryApi(true));
    await page.getByRole("button", { name: "Create a new link" }).click();
    await expect.element(screen.getByTestId("ics-link")).toBeVisible();

    await page.getByRole("button", { name: "Revoke the link" }).click();

    await expect.element(screen.getByText("No active link.")).toBeVisible();
    await expect
      .element(screen.getByTestId("ics-link"))
      .not.toBeInTheDocument();
  });

  it("replaces the shown URL when a new link is created", async () => {
    const screen = await renderPage(memoryApi(true));
    await page.getByRole("button", { name: "Create a new link" }).click();
    await page.getByRole("button", { name: "Create a new link" }).click();
    await expect
      .element(screen.getByText("ics_secret2", { exact: false }))
      .toBeVisible();
    await expect
      .element(screen.getByText("ics_secret1", { exact: false }))
      .not.toBeInTheDocument();
  });

  it("explains how to subscribe from Google Calendar", async () => {
    const screen = await renderPage(memoryApi());
    await expect
      .element(screen.getByText("Subscribe from Google Calendar"))
      .toBeVisible();
    await expect.element(screen.getByText("Click Add calendar.")).toBeVisible();
  });

  it("shows an error when the server refuses", async () => {
    const api = memoryApi();
    api.create = async () => {
      throw new Error("boom");
    };
    const screen = await renderPage(api);
    await page
      .getByRole("button", { name: "Create the subscription link" })
      .click();
    await expect
      .element(screen.getByText("The request failed. Try again."))
      .toBeVisible();
  });
});
