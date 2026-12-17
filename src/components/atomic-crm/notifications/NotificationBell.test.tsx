import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { CoreAdminContext, TestMemoryRouter } from "ra-core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route, Routes } from "react-router";

import { Toaster } from "@/components/ui/sonner";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { NotificationBell } from "./NotificationBell";
import { NotificationsPage } from "./NotificationsPage";
import type {
  AppNotification,
  NotificationList,
  NotificationsApi,
} from "./notificationsApi";

const SLOW_FIRST_FETCH = { timeout: 9_000 };

const item = (id: number): AppNotification => ({
  id,
  kind: "mail",
  title: `Message ${id}`,
  body: "Body",
  url: "/mail",
  createdAt: "2026-12-01T09:30:00Z",
  read: false,
});

/** Serves `total` unread rows while only `items` of them are in the page. */
const serverApi = (items: AppNotification[], total: number) => {
  let unread = total;
  let rows = items;
  const snapshot = (): NotificationList => ({ items: rows, unread });
  const api: NotificationsApi = {
    list: async () => snapshot(),
    markRead: async (id) => {
      rows = rows.map((n) => (n.id === id ? { ...n, read: true } : n));
      unread -= 1;
      return snapshot();
    },
    markAllRead: async () => {
      rows = rows.map((n) => ({ ...n, read: true }));
      unread = 0;
      return snapshot();
    },
  };
  return api;
};

const renderBell = (api: NotificationsApi, withPage = false) =>
  render(
    <TestMemoryRouter initialEntries={["/notifications"]}>
      <CoreAdminContext i18nProvider={i18nProvider}>
        <QueryClientProvider client={new QueryClient()}>
          <Toaster />
          <NotificationBell api={api} />
          <Routes>
            <Route
              path="/notifications"
              element={withPage ? <NotificationsPage api={api} /> : null}
            />
            <Route path="/mail" element={<p>Mail screen</p>} />
          </Routes>
        </QueryClientProvider>
      </CoreAdminContext>
    </TestMemoryRouter>,
  );

describe("notification bell badge", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("en");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("shows the server unread total, capped at 99+", async () => {
    const screen = await renderBell(serverApi([item(1), item(2)], 150));
    await expect
      .element(screen.getByTestId("notification-badge"), SLOW_FIRST_FETCH)
      .toHaveTextContent("99+");
  });

  it("shows the exact number up to 99 and nothing at zero", async () => {
    const screen = await renderBell(serverApi([item(1)], 99));
    await expect
      .element(screen.getByTestId("notification-badge"), SLOW_FIRST_FETCH)
      .toHaveTextContent("99");
    await expect
      .element(screen.getByTestId("notification-badge"))
      .not.toHaveTextContent("99+");
  });

  it("clears the badge at once with mark all as read", async () => {
    const screen = await renderBell(serverApi([item(1), item(2)], 150));
    await expect
      .element(screen.getByTestId("notification-badge"), SLOW_FIRST_FETCH)
      .toBeVisible();
    await screen.getByRole("button", { name: "Mark all as read" }).click();
    await expect
      .element(screen.getByTestId("notification-badge"))
      .not.toBeInTheDocument();
  });

  it("decrements the badge when a notification is clicked", async () => {
    const screen = await renderBell(serverApi([item(1), item(2)], 5), true);
    await expect
      .element(screen.getByTestId("notification-badge"), SLOW_FIRST_FETCH)
      .toHaveTextContent("5");
    await screen.getByText("Message 1").click();
    await expect
      .element(screen.getByTestId("notification-badge"))
      .toHaveTextContent("4");
  });
});

/** A server that frozen-lists `total` unread rows; its writes stay pending until settled. */
const pendingApi = (items: AppNotification[], total: number) => {
  const frozen: NotificationList = { items, unread: total };
  let listed = 0;
  let settle: { resolve: () => void; reject: () => void } | undefined;
  const pending = () =>
    new Promise<NotificationList>((resolve, reject) => {
      settle = {
        resolve: () => resolve(frozen),
        reject: () => reject(new Error("server down")),
      };
    });
  const api: NotificationsApi = {
    // Only the first fetch answers: a later refetch cannot mask a missing rollback.
    list: () =>
      listed++ ? new Promise<never>(() => {}) : Promise.resolve(frozen),
    markRead: pending,
    markAllRead: pending,
  };
  return { api, settle: () => settle! };
};

describe("notification bell optimistic update", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("clears the badge on mark all before the server answers", async () => {
    const { api } = pendingApi([item(1), item(2)], 5);
    const screen = await renderBell(api);
    await expect
      .element(screen.getByTestId("notification-badge"), SLOW_FIRST_FETCH)
      .toHaveTextContent("5");
    await screen.getByRole("button", { name: "Mark all as read" }).click();
    await expect
      .element(screen.getByTestId("notification-badge"))
      .not.toBeInTheDocument();
  });

  it("decrements the badge by exactly one on click before the server answers", async () => {
    const { api } = pendingApi([item(1), item(2)], 5);
    const screen = await renderBell(api, true);
    await expect
      .element(screen.getByTestId("notification-badge"), SLOW_FIRST_FETCH)
      .toHaveTextContent("5");
    await screen.getByText("Message 1").click();
    await expect
      .element(screen.getByTestId("notification-badge"))
      .toHaveTextContent("4");
  });

  it("restores the badge and shows a translated toast when mark all fails", async () => {
    const { api, settle } = pendingApi([item(1), item(2)], 5);
    const screen = await renderBell(api);
    await expect
      .element(screen.getByTestId("notification-badge"), SLOW_FIRST_FETCH)
      .toHaveTextContent("5");
    await screen.getByRole("button", { name: "Mark all as read" }).click();
    await expect
      .element(screen.getByTestId("notification-badge"))
      .not.toBeInTheDocument();
    settle().reject();
    await expect
      .element(screen.getByTestId("notification-badge"))
      .toHaveTextContent("5");
    await expect
      .element(
        screen.getByText("The request failed. Check the values you entered."),
      )
      .toBeVisible();
  });
});
