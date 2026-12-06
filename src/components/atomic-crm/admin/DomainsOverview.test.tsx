import { I18nContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StoryWrapper } from "@/test/StoryWrapper";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import { testI18nProvider } from "../providers/commons/i18nProvider";
import { AccountsApiContext, type AccountsApi } from "./accountsApi";
import { AdminApiContext, type AdminApi, type AdminDomain } from "./adminApi";
import { DomainDetail } from "./DomainDetail";
import { OverviewTab } from "./OverviewTab";
import { ServerApiContext, type DnsCheck, type ServerApi } from "./serverApi";

// Domain detail and overview against in-memory stand-ins for the routes: what
// the user sees about the DNS status, the failing records, the copy icons and
// the overview tiles.

const data = {
  users: [{ id: 1, email: "root@example.test", role: "super-admin" }],
} as unknown as Partial<Db>;

const domain: AdminDomain = {
  id: "b",
  name: "cosmohpi.com",
  description: null,
  enabled: true,
  aliases: [],
  createdAt: "2026-11-01T08:00:00Z",
};

const never = <T,>() => new Promise<T>(() => {});

const check: DnsCheck = {
  domainId: "b",
  domain: "cosmohpi.com",
  checkedAt: "2026-11-30T09:00:00Z",
  ok: false,
  results: [
    {
      kind: "mx",
      name: "cosmohpi.com.",
      type: "MX",
      expected: "10 mail.cosmohpi.com.",
      status: "ok",
      found: [],
    },
    {
      kind: "spf",
      name: "cosmohpi.com.",
      type: "TXT",
      expected: "v=spf1 mx -all",
      status: "different",
      found: ["v=spf1 -all"],
    },
  ],
};

const serverApi = {
  dns: async () => ({
    domainId: "b",
    domain: "cosmohpi.com",
    records: [
      {
        kind: "mx",
        name: "cosmohpi.com.",
        type: "MX",
        ttl: 3600,
        value: "10 mail.cosmohpi.com.",
        text: "",
      },
      {
        kind: "spf",
        name: "cosmohpi.com.",
        type: "TXT",
        ttl: 3600,
        value: "v=spf1 mx -all",
        text: "",
      },
      {
        kind: "other",
        name: "_submissions._tcp.cosmohpi.com.",
        type: "SRV",
        ttl: 3600,
        value: "0 1 465 mail.cosmohpi.com.",
        text: "",
      },
    ],
  }),
  checkDns: async () => check,
  todo: async () => ({ items: [], partial: false }),
  queue: async () => ({ items: [], total: 4, partial: false }),
  accountAliases: async () => [],
} as unknown as ServerApi;

const adminApi = {
  listDomains: async () => [domain],
  listDkim: async () => [],
} as unknown as AdminApi;

const accountsApi = {
  list: async () => [{ id: "u1" }, { id: "u2" }],
} as unknown as AccountsApi;

const pendingServerApi = {
  dns: never,
  checkDns: never,
  todo: never,
  queue: never,
  accountAliases: never,
} as unknown as ServerApi;
const pendingAdminApi = {
  listDomains: never,
  listDkim: never,
} as unknown as AdminApi;
const pendingAccountsApi = { list: never } as unknown as AccountsApi;

const Providers = ({
  children,
  server = serverApi,
  admin = adminApi,
  accounts = accountsApi,
}: {
  children: React.ReactNode;
  server?: ServerApi;
  admin?: AdminApi;
  accounts?: AccountsApi;
}) => (
  <StoryWrapper
    data={data}
    authProvider={{
      getIdentity: async () => ({ id: "root@example.test", fullName: "Root" }),
    }}
  >
    <AdminApiContext.Provider value={admin}>
      <AccountsApiContext.Provider value={accounts}>
        <ServerApiContext.Provider value={server}>
          <I18nContextProvider value={testI18nProvider}>
            {children}
          </I18nContextProvider>
        </ServerApiContext.Provider>
      </AccountsApiContext.Provider>
    </AdminApiContext.Provider>
  </StoryWrapper>
);

const renderDetail = () =>
  render(
    <Providers>
      <DomainDetail
        domain={domain}
        tab="overview"
        onTab={() => {}}
        onDelete={() => {}}
      />
    </Providers>,
  );

const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
const stats = () =>
  document.querySelector('[data-slot="overview-stats"]') as HTMLElement;
const columns = (el: HTMLElement) =>
  getComputedStyle(el).gridTemplateColumns.split(" ").length;
const skeletons = () => stats().querySelectorAll('[data-slot="skeleton"]');

describe("Domain detail", () => {
  afterEach(async () => {
    await page.viewport(1280, 800);
    vi.restoreAllMocks();
  });

  it("shows no status before a check, then exactly one status badge in the header and none in the rows", async () => {
    // Arrange
    const screen = await renderDetail();
    await expect.element(screen.getByText("v=spf1 mx -all")).toBeVisible();
    const header = () =>
      document.querySelector('[data-slot="domain-header"]') as HTMLElement;
    expect(header().querySelectorAll("[data-status]")).toHaveLength(0);
    await expect.element(screen.getByText("Not checked yet.")).toBeVisible();

    // Act
    await page.getByRole("button", { name: "Check DNS" }).click();

    // Assert
    await expect.element(screen.getByText("1 to fix")).toBeVisible();
    expect(header().querySelectorAll("[data-status]")).toHaveLength(1);
    expect(document.querySelectorAll("[data-status]")).toHaveLength(1);
    expect(document.querySelector("table [data-status]")).toBeNull();
  });

  it("tints and labels the failing record only", async () => {
    // Arrange
    const screen = await renderDetail();
    await expect.element(screen.getByText("v=spf1 mx -all")).toBeVisible();

    // Act
    await page.getByRole("button", { name: "Check DNS" }).click();

    // Assert
    await expect.element(screen.getByText("1 to fix")).toBeVisible();
    const failing = document.querySelector(
      'tr[data-record-state="different"]',
    ) as HTMLElement;
    expect(failing.textContent).toContain("v=spf1 mx -all");
    expect(failing.className).toContain("bg-warning/5");
    expect(failing.textContent).toContain("To fix");
    const good = document.querySelector(
      'tr[data-record-state="ok"]',
    ) as HTMLElement;
    expect(good.textContent).toContain("10 mail.cosmohpi.com.");
    expect(good.className).not.toContain("bg-warning");
  });

  it("has one copy icon per record row, and a click puts the value on the clipboard", async () => {
    // Arrange
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined);
    const screen = await renderDetail();
    await expect.element(screen.getByText("v=spf1 mx -all")).toBeVisible();
    const copies = page.getByRole("button", { name: /^Copy the value of/ });
    expect(copies.elements()).toHaveLength(3);
    expect(document.querySelectorAll("tbody tr")).toHaveLength(3);

    // Act
    const mxCopy = page.getByRole("button", {
      name: "Copy the value of MX cosmohpi.com.",
    });
    await mxCopy.click();

    // Assert
    await expect.element(mxCopy).toHaveAttribute("data-action", "copied");
    expect(writeText).toHaveBeenCalledWith("10 mail.cosmohpi.com.");
  });

  it.each([360, 390, 430])(
    "keeps the copy icons and the check button at least 44 px at %i px",
    async (w) => {
      // Arrange
      await page.viewport(w, 800);
      const screen = await renderDetail();
      await expect.element(screen.getByText("v=spf1 mx -all")).toBeVisible();
      await frame();

      // Assert
      const targets = [
        ...page.getByRole("button", { name: /^Copy the value of/ }).elements(),
        page.getByRole("button", { name: "Check DNS" }).element(),
      ];
      expect(targets).toHaveLength(4);
      for (const target of targets) {
        const box = target.getBoundingClientRect();
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
      }
      expect(
        document.documentElement.scrollWidth - window.innerWidth,
      ).toBeLessThanOrEqual(0);
    },
  );

  it("never shows a 'Main domain' label", async () => {
    const screen = await renderDetail();
    await expect.element(screen.getByText("v=spf1 mx -all")).toBeVisible();
    expect(document.body.textContent).not.toMatch(/main domain/i);
  });
});

describe("Overview tiles", () => {
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it("shows four skeleton tiles and no dash while the counts load", async () => {
    // Arrange / Act
    await render(
      <Providers
        server={pendingServerApi}
        admin={pendingAdminApi}
        accounts={pendingAccountsApi}
      >
        <OverviewTab onOpen={() => {}} />
      </Providers>,
    );

    // Assert
    await expect
      .poll(() => stats()?.querySelectorAll('[data-slot="skeleton"]').length)
      .toBe(4);
    expect(stats().textContent).not.toContain("–");
  });

  it("replaces the skeletons by the counts once loaded", async () => {
    // Arrange / Act
    await render(
      <Providers>
        <OverviewTab onOpen={() => {}} />
      </Providers>,
    );

    // Assert
    await expect.poll(() => skeletons().length).toBe(0);
    const values = [...stats().querySelectorAll("strong")].map(
      (el) => el.textContent,
    );
    expect(values).toEqual(["1", "2", "0", "4"]);
  });

  it.each([
    [1440, 4],
    [768, 2],
    [390, 1],
  ])("lays the tiles out in %i px as %i column(s)", async (width, expected) => {
    // Arrange
    await page.viewport(width, 900);
    await render(
      <Providers>
        <OverviewTab onOpen={() => {}} />
      </Providers>,
    );
    await expect.poll(() => skeletons().length).toBe(0);
    await frame();

    // Assert
    expect(columns(stats())).toBe(expected);
  });
});
