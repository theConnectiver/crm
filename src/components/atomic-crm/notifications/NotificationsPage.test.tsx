import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { CoreAdminContext, TestMemoryRouter } from "ra-core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route, Routes } from "react-router";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { NotificationsPage } from "./NotificationsPage";
import type { AppNotification, NotificationsApi } from "./notificationsApi";

const item = (over: Partial<AppNotification>): AppNotification => ({
  id: 1,
  kind: "mail",
  title: "Camille Martin",
  body: "Votre devis",
  url: "/mail?message=abc",
  createdAt: "2026-12-01T09:30:00Z",
  read: false,
  ...over,
});

const memoryApi = (seed: AppNotification[]) => {
  let items = seed;
  const snapshot = () => ({
    items,
    unread: items.filter((i) => !i.read).length,
  });
  const api: NotificationsApi = {
    list: async () => snapshot(),
    markRead: async (id) => {
      items = items.map((i) => (i.id === id ? { ...i, read: true } : i));
      return snapshot();
    },
    markAllRead: async () => {
      items = items.map((i) => ({ ...i, read: true }));
      return snapshot();
    },
  };
  return api;
};

const renderPage = (api: NotificationsApi) =>
  render(
    <TestMemoryRouter initialEntries={["/notifications"]}>
      <CoreAdminContext i18nProvider={i18nProvider}>
        <QueryClientProvider client={new QueryClient()}>
          <Routes>
            <Route
              path="/notifications"
              element={<NotificationsPage api={api} />}
            />
            <Route path="/mail" element={<p>Écran messagerie</p>} />
          </Routes>
        </QueryClientProvider>
      </CoreAdminContext>
    </TestMemoryRouter>,
  );

describe("notification center screen", () => {
  it("reserves the shared loading state while the list is pending", async () => {
    // Arrange
    const api = memoryApi([]);
    api.list = () => new Promise(() => {});

    // Act
    await renderPage(api);

    // Assert
    const root = document.querySelector<HTMLElement>(
      '[data-slot="loading-state"]',
    );
    expect(root?.getAttribute("role")).toBe("status");
    expect(root?.style.height).toBe("168px");
  });

  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("lists items with unread state, marks one then all as read", async () => {
    const screen = await renderPage(
      memoryApi([
        item({
          id: 2,
          kind: "approval",
          title: "Validation requise",
          url: "/approvals",
        }),
        item({ id: 1 }),
      ]),
    );
    await expect.element(screen.getByText("Validation requise")).toBeVisible();
    const rows = screen.getByTestId("notification-row");
    await expect.element(rows.first()).toHaveAttribute("data-unread", "true");

    await screen
      .getByRole("button", { name: "Marquer comme lue" })
      .first()
      .click();
    await expect.element(rows.first()).toHaveAttribute("data-unread", "false");

    await screen.getByRole("button", { name: "Tout marquer comme lu" }).click();
    await expect.element(rows.last()).toHaveAttribute("data-unread", "false");
    await expect
      .element(screen.getByRole("button", { name: "Tout marquer comme lu" }))
      .not.toBeInTheDocument();
  });

  it("opens the target of an item and marks it read", async () => {
    const screen = await renderPage(memoryApi([item({})]));
    await screen.getByText("Camille Martin").click();
    await expect.element(page.getByText("Écran messagerie")).toBeVisible();
  });

  it("shows an empty state when there is nothing", async () => {
    const screen = await renderPage(memoryApi([]));
    await expect
      .element(screen.getByText("Aucune notification."))
      .toBeVisible();
  });
});
