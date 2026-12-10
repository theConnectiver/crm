import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter, Route, Routes } from "react-router";

import type { NotificationsApi } from "./notificationsApi";
import { BELL_FIRST_FETCH_MS, useNotifications } from "./useNotifications";

const Shell = ({ api }: { api: NotificationsApi }) => {
  const { data } = useNotifications(api);
  return (
    <main>
      <span>unread:{data?.unread ?? "none"}</span>
      <Link to="/a">a</Link> <Link to="/b">b</Link>
    </main>
  );
};

const mount = (api: NotificationsApi) => {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Routes>
          {["/", "/a", "/b"].map((path) => (
            <Route key={path} path={path} element={<Shell api={api} />} />
          ))}
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

const apiOf = (list: NotificationsApi["list"]): NotificationsApi => ({
  list,
  markRead: async () => ({ items: [], unread: 0 }),
  markAllRead: async () => ({ items: [], unread: 0 }),
});

describe("useNotifications", () => {
  it("fetches once while the user moves across routes", async () => {
    let calls = 0;
    mount(
      apiOf(async () => {
        calls += 1;
        return { items: [], unread: 3 };
      }),
    );
    await expect.element(page.getByText("unread:3")).toBeVisible();
    await page.getByRole("link", { name: "a" }).click();
    await page.getByRole("link", { name: "b" }).click();
    await expect.element(page.getByText("unread:3")).toBeVisible();
    expect(calls).toBe(1);
  });

  it("keeps the shell rendered when the fetch is rate limited", async () => {
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => errors.push(e);
    window.addEventListener("error", onError);
    mount(
      apiOf(async () => {
        throw Object.assign(new Error("Too many requests"), { status: 429 });
      }),
    );
    await expect.element(page.getByRole("main")).toBeVisible();
    await expect.element(page.getByText("unread:none")).toBeVisible();
    window.removeEventListener("error", onError);
    expect(errors).toEqual([]);
  });

  describe("bell (not live) at desktop width", () => {
    const Bell = ({ api }: { api: NotificationsApi }) => {
      const { data } = useNotifications(api, { live: false });
      return (
        <main>
          <span>unread:{data?.unread ?? "none"}</span>
        </main>
      );
    };
    const mountBell = (api: NotificationsApi) =>
      render(
        <QueryClientProvider client={new QueryClient()}>
          <Bell api={api} />
        </QueryClientProvider>,
      );

    it("adds no request when the page is left at once, then one request", async () => {
      await page.viewport(1440, 900);
      let calls = 0;
      const screen = await mountBell(
        apiOf(async () => {
          calls += 1;
          return { items: [], unread: 2 };
        }),
      );
      await expect.element(page.getByRole("main")).toBeVisible();
      expect(calls).toBe(0);
      await expect
        .element(page.getByText("unread:2"), {
          timeout: BELL_FIRST_FETCH_MS + 3_000,
        })
        .toBeVisible();
      expect(calls).toBe(1);
      await screen.unmount();
    });

    it("leaves the shell rendered when the first fetch is a 429", async () => {
      await page.viewport(1440, 900);
      await mountBell(
        apiOf(async () => {
          throw Object.assign(new Error("Too many requests"), { status: 429 });
        }),
      );
      await expect.element(page.getByRole("main")).toBeVisible();
      await new Promise((r) => setTimeout(r, BELL_FIRST_FETCH_MS + 500));
      await expect.element(page.getByText("unread:none")).toBeVisible();
    });
  });
});
