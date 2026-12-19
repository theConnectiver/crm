import { I18nContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import { Sidebar } from "../layout/Sidebar";
import { testI18nProvider } from "../providers/commons/i18nProvider";
import { AccountsApiContext, type AccountsApi } from "./accountsApi";
import {
  AdminApiContext,
  type AdminApi,
  type AdminDomain,
  type DkimKey,
} from "./adminApi";
import { AdministrationPage } from "./AdministrationPage";
import { ServerApiContext, type ServerApi } from "./serverApi";

const data = {
  users: [
    { id: 1, email: "root@example.test", role: "super-admin" },
    { id: 2, email: "bob@example.test", role: "user" },
  ],
} as unknown as Partial<Db>;

const signedInAs = (email: string) => ({
  getIdentity: async () => ({ id: email, fullName: email }),
});

/** An in-memory stand-in for the server routes: the real ones are tested in server/test. */
const fakeApi = (): AdminApi & { deleted: string[] } => {
  let domains: AdminDomain[] = [
    {
      id: "b",
      name: "cosmohpi.com",
      description: "Domaine principal",
      enabled: true,
      aliases: [],
      createdAt: "2026-11-01T08:00:00Z",
    },
  ];
  let keys: DkimKey[] = [];
  const deleted: string[] = [];
  return {
    deleted,
    listDomains: async () => domains,
    createDomain: async ({ name, description }) => {
      const domain = {
        id: `n${domains.length}`,
        name,
        description: description ?? null,
        enabled: true,
        aliases: [],
        createdAt: "2026-11-30T08:00:00Z",
      };
      domains = [...domains, domain];
      return domain;
    },
    updateDomain: async (id, patch) => {
      domains = domains.map((d) =>
        d.id === id
          ? {
              ...d,
              ...(patch.description !== undefined
                ? { description: patch.description }
                : {}),
              ...(patch.enabled !== undefined
                ? { enabled: patch.enabled }
                : {}),
            }
          : d,
      );
      return domains.find((d) => d.id === id)!;
    },
    deleteDomain: async (id) => {
      deleted.push(id);
      domains = domains.filter((d) => d.id !== id);
      return null;
    },
    listDkim: async (domainId) => keys.filter((k) => k.domainId === domainId),
    createDkim: async (domainId, { algorithm, selector }) => {
      const key: DkimKey = {
        id: "k1",
        domainId,
        selector: selector ?? "auto",
        algorithm:
          algorithm === "rsa" ? "Dkim1RsaSha256" : "Dkim1Ed25519Sha256",
        stage: "active",
        createdAt: "2026-11-30T08:00:00Z",
        dnsRecord: {
          name: `${selector}._domainkey.cosmohpi.com.`,
          type: "TXT",
          value: "v=DKIM1; k=rsa; p=ABC",
          text: `${selector}._domainkey.cosmohpi.com. IN TXT "v=DKIM1; k=rsa; p=ABC"`,
        },
      };
      keys = [...keys, key];
      return key;
    },
    deleteDkim: async (_domainId, keyId) => {
      keys = keys.filter((k) => k.id !== keyId);
      return null;
    },
  };
};

// The accounts panel (AD3) is tested in AccountsPanel.test.tsx.
const noAccounts = { list: async () => [] } as unknown as AccountsApi;

// The DNS, queue, alias and list calls are tested in ServerScreen.test.tsx.
const noServer = {
  todo: async () => ({ items: [], partial: false }),
  queue: async () => ({ items: [], total: 0, partial: false }),
  dns: async (domainId: string) => ({ domainId, domain: "", records: [] }),
  accountAliases: async () => [],
} as unknown as ServerApi;

const Screen = ({ email, api }: { email: string; api: AdminApi }) => (
  <StoryWrapper data={data} authProvider={signedInAs(email)}>
    <AdminApiContext.Provider value={api}>
      <AccountsApiContext.Provider value={noAccounts}>
        <ServerApiContext.Provider value={noServer}>
          <I18nContextProvider value={testI18nProvider}>
            {/* The shell's own layout: a stacked, viewport-tall sticky sidebar
                would cover the page and swallow clicks on its left column. */}
            <div className="min-h-dvh md:flex">
              <Sidebar />
              <main className="min-w-0 flex-1 p-6">
                <AdministrationPage />
              </main>
            </div>
          </I18nContextProvider>
        </ServerApiContext.Provider>
      </AccountsApiContext.Provider>
    </AdminApiContext.Provider>
  </StoryWrapper>
);

describe("Administration module", () => {
  it("shows the menu entry and the domains to the super-admin", async () => {
    const screen = await render(
      <Screen email="root@example.test" api={fakeApi()} />,
    );
    // The server entries sit in the Settings footer, collapsed outside it.
    await page.getByRole("button", { name: "Settings" }).click();
    await expect
      .element(screen.getByRole("link", { name: "Domains and accounts" }))
      .toBeVisible();
    await page.getByRole("tab", { name: "Domains" }).click();
    await expect.element(screen.getByText("cosmohpi.com").last()).toBeVisible();
  });

  it("shows neither the menu entry nor the page to a plain user", async () => {
    const screen = await render(
      <Screen email="bob@example.test" api={fakeApi()} />,
    );
    await expect
      .element(screen.getByRole("link", { name: "Contacts" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Domains and accounts" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("heading", { name: "Domains" }))
      .not.toBeInTheDocument();
  });

  it("adds a domain to the list", async () => {
    const screen = await render(
      <Screen email="root@example.test" api={fakeApi()} />,
    );
    await page.getByRole("tab", { name: "Domains" }).click();
    await page.getByRole("button", { name: "Add domain" }).click();
    await page.getByLabelText("Domain name").fill("exemple.fr");
    await page.getByRole("button", { name: "Save" }).click();
    await expect.element(screen.getByText("exemple.fr").last()).toBeVisible();
  });

  it("generates a DKIM key and shows the DNS record to publish", async () => {
    const screen = await render(
      <Screen email="root@example.test" api={fakeApi()} />,
    );
    // The DKIM keys are the DKIM tab of the domain (was a "DKIM keys" button).
    await page.getByRole("tab", { name: "Domains" }).click();
    await page.getByRole("tab", { name: "DKIM" }).click();
    await page.getByLabelText("Selector").fill("crm1");
    await page.getByRole("button", { name: "Generate a key" }).click();
    await expect
      .element(
        screen.getByText(
          'crm1._domainkey.cosmohpi.com. IN TXT "v=DKIM1; k=rsa; p=ABC"',
        ),
      )
      .toBeVisible();
    await page.getByRole("button", { name: "Delete key crm1" }).click();
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect.element(screen.getByText("No DKIM keys.")).toBeVisible();
  });

  it("hides a deleted domain at once behind an Undo toast: no dialog, no DELETE yet", async () => {
    // Arrange
    const api = fakeApi();
    const screen = await render(<Screen email="root@example.test" api={api} />);
    await page.getByRole("tab", { name: "Domains" }).click();
    // Act
    await page.getByRole("button", { name: "Delete cosmohpi.com" }).click();
    // Assert
    await expect
      .element(page.getByText("Domain cosmohpi.com deleted"))
      .toBeVisible();
    await expect.element(screen.getByText("No domains.")).toBeVisible();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(api.deleted).toEqual([]);
  });

  it("puts the domain back and sends no DELETE when Undo is pressed", async () => {
    const api = fakeApi();
    const screen = await render(<Screen email="root@example.test" api={api} />);
    await page.getByRole("tab", { name: "Domains" }).click();
    await page.getByRole("button", { name: "Delete cosmohpi.com" }).click();

    await page.getByRole("button", { name: "Undo" }).click();

    await expect
      .element(page.getByRole("button", { name: "Delete cosmohpi.com" }))
      .toBeVisible();
    screen.unmount();
    expect(api.deleted).toEqual([]);
  });

  it("sends exactly one DELETE when the page is left with the toast still up", async () => {
    const api = fakeApi();
    const screen = await render(<Screen email="root@example.test" api={api} />);
    await page.getByRole("tab", { name: "Domains" }).click();
    await page.getByRole("button", { name: "Delete cosmohpi.com" }).click();

    screen.unmount();

    expect(api.deleted).toEqual(["b"]);
  });
});
