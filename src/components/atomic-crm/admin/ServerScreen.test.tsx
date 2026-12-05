import { I18nContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import { testI18nProvider } from "../providers/commons/i18nProvider";
import { AccountsApiContext, type AccountsApi } from "./accountsApi";
import { AdminApiContext, type AdminApi } from "./adminApi";
import { AdministrationPage } from "./AdministrationPage";
import {
  ServerApiContext,
  type DnsCheck,
  type GroupView,
  type ListView,
  type QueueItem,
  type ServerApi,
} from "./serverApi";

// The Serveur screen against an in-memory stand-in for the routes (the real
// ones are tested in server/test): each tab shows the data it is given, and the
// R14 labels say what the server really does.

const data = {
  users: [{ id: 1, email: "root@example.test", role: "super-admin" }],
} as unknown as Partial<Db>;

const adminApi = {
  listDomains: async () => [
    {
      id: "b",
      name: "cosmohpi.com",
      description: "Domaine principal",
      enabled: true,
      aliases: [],
      createdAt: "2026-11-01T08:00:00Z",
    },
  ],
  listDkim: async () => [],
} as unknown as AdminApi;

const accountsApi = {
  list: async () => [
    {
      id: "u1",
      name: "root",
      email: "root@cosmohpi.com",
      description: null,
      quotaBytes: 1073741824,
      usedBytes: 5242880,
      hasPassword: true,
      createdAt: "2026-11-01T08:00:00Z",
      adopted: true,
      role: "super-admin",
      disabled: false,
    },
    {
      id: "u2",
      name: "alice",
      email: "alice@cosmohpi.com",
      description: null,
      quotaBytes: null,
      usedBytes: 0,
      hasPassword: true,
      createdAt: "2026-11-02T08:00:00Z",
      adopted: true,
      role: "user",
      disabled: false,
    },
  ],
} as unknown as AccountsApi;

const queued: QueueItem = {
  id: "q1",
  returnPath: "alice@cosmohpi.com",
  size: 2048,
  createdAt: "2026-11-30T07:00:00Z",
  nextRetry: "2026-11-30T07:05:00Z",
  priority: 0,
  state: "failing",
  recipients: [
    {
      address: "bob@example.org",
      status: "TemporaryFailure",
      queueName: "remote",
      retryCount: 4,
      retryDue: "2026-11-30T07:05:00Z",
      error: {
        type: "ConnectionError",
        code: 421,
        enhanced: null,
        host: "mx.example.org",
        message: "Service unavailable",
      },
    },
  ],
};

const group: GroupView = {
  id: "g1",
  name: "equipe",
  emailAddress: "equipe@cosmohpi.com",
  description: null,
  domainId: "b",
  createdAt: "2026-11-02T08:00:00Z",
  aliases: [],
  members: [{ id: "u1", name: "root", emailAddress: "root@cosmohpi.com" }],
};
const list: ListView = {
  id: "l1",
  name: "annonces",
  emailAddress: "annonces@cosmohpi.com",
  description: null,
  domainId: "b",
  recipients: ["bob@example.org"],
};

const serverApi = () => {
  const calls: string[] = [];
  const api = {
    todo: async () => ({
      items: [
        {
          kind: "domain-without-dkim",
          severity: "warning",
          subjectId: "b",
          label: "cosmohpi.com",
          detail: "",
        },
      ],
      partial: false,
    }),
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
    checkDns: async (): Promise<DnsCheck> => {
      calls.push("checkDns");
      return {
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
    },
    accountAliases: async (id: string) =>
      id === "u1"
        ? [
            {
              key: "0",
              name: "postmaster",
              domainId: "b",
              address: "postmaster@cosmohpi.com",
              enabled: true,
              description: null,
            },
          ]
        : [],
    groups: async () => [group],
    lists: async () => [list],
    queue: async () => ({ items: [queued], total: 1, partial: false }),
    advanceQueueRetry: async (id: string) => {
      calls.push(`advance:${id}`);
      return queued;
    },
    deleteQueued: async (id: string) => {
      calls.push(`delete:${id}`);
      return null;
    },
    deleteAlias: async (ownerId: string, key: string) => {
      calls.push(`deleteAlias:${ownerId}/${key}`);
      return null;
    },
    deleteGroup: async (id: string) => {
      calls.push(`deleteGroup:${id}`);
      return null;
    },
    deleteList: async (id: string) => {
      calls.push(`deleteList:${id}`);
      return null;
    },
  } as unknown as ServerApi;
  return { api, calls };
};

const Screen = ({ api }: { api: ServerApi }) => (
  <StoryWrapper
    data={data}
    authProvider={{
      getIdentity: async () => ({ id: "root@example.test", fullName: "Root" }),
    }}
  >
    <AdminApiContext.Provider value={adminApi}>
      <AccountsApiContext.Provider value={accountsApi}>
        <ServerApiContext.Provider value={api}>
          <I18nContextProvider value={testI18nProvider}>
            <AdministrationPage />
          </I18nContextProvider>
        </ServerApiContext.Provider>
      </AccountsApiContext.Provider>
    </AdminApiContext.Provider>
  </StoryWrapper>
);

describe("Serveur screen", () => {
  it("shows the counts, the services and what needs handling", async () => {
    const screen = await render(<Screen api={serverApi().api} />);
    await expect.element(screen.getByText("Queued messages")).toBeVisible();
    await expect.element(screen.getByText("Incoming SMTP")).toBeVisible();
    await expect
      .element(screen.getByText("cosmohpi.com: no DKIM key"))
      .toBeVisible();
  });

  it("opens the DKIM tab of the domain from 'To handle'", async () => {
    const screen = await render(<Screen api={serverApi().api} />);
    await page
      .getByRole("button", { name: "Open: cosmohpi.com: no DKIM key" })
      .click();
    await expect
      .element(screen.getByRole("tab", { name: "DKIM" }))
      .toHaveAttribute("aria-selected", "true");
    await expect.element(screen.getByText("No DKIM keys.")).toBeVisible();
  });

  it("lists the records to publish by purpose and checks the DNS only on request", async () => {
    const { api, calls } = serverApi();
    const screen = await render(<Screen api={api} />);
    await page.getByRole("tab", { name: "Domains" }).click();
    await expect.element(screen.getByText("Not checked yet.")).toBeVisible();
    await expect.element(screen.getByText("v=spf1 mx -all")).toBeVisible();
    expect(calls).toEqual([]);

    await page.getByRole("tab", { name: "SPF" }).click();
    await expect.element(screen.getByText("v=spf1 mx -all")).toBeVisible();
    await expect
      .element(screen.getByText("10 mail.cosmohpi.com."))
      .not.toBeInTheDocument();

    await page.getByRole("button", { name: "Check DNS" }).click();
    await expect.element(screen.getByText("To fix").first()).toBeVisible();
    await expect
      .element(screen.getByText("The DNS answers: v=spf1 -all"))
      .toBeVisible();
    expect(calls).toEqual(["checkDns"]);
  });

  it("says when a kind has no record to publish and shows the server records", async () => {
    const screen = await render(<Screen api={serverApi().api} />);
    await page.getByRole("tab", { name: "Domains" }).click();
    await expect
      .element(screen.getByText("_submissions._tcp.cosmohpi.com."))
      .toBeVisible();
    await page.getByRole("tab", { name: "DMARC" }).click();
    await expect
      .element(screen.getByText("No DMARC record to publish."))
      .toBeVisible();
    await page.getByRole("tab", { name: "MTA-STS" }).click();
    await expect
      .element(screen.getByText("No MTA-STS record to publish."))
      .toBeVisible();
    await page.getByRole("tab", { name: "TLS-RPT" }).click();
    await expect
      .element(screen.getByText("No TLS-RPT record to publish."))
      .toBeVisible();
  });

  it("shows accounts with their quota use", async () => {
    const screen = await render(<Screen api={serverApi().api} />);
    await page.getByRole("tab", { name: "Accounts" }).click();
    await expect.element(screen.getByText("alice@cosmohpi.com")).toBeVisible();
    await expect.element(screen.getByText("5 Mo used of 1 Go")).toBeVisible();
  });

  it("shows aliases, groups and mailing lists", async () => {
    const screen = await render(<Screen api={serverApi().api} />);
    await page.getByRole("tab", { name: "Aliases and lists" }).click();
    await expect
      .element(screen.getByText("postmaster@cosmohpi.com"))
      .toBeVisible();
    await expect.element(screen.getByText("equipe@cosmohpi.com")).toBeVisible();
    await expect
      .element(screen.getByText("annonces@cosmohpi.com"))
      .toBeVisible();
    await expect.element(screen.getByText("bob@example.org")).toBeVisible();
  });

  it("calls the queue action by its honest name and deletes with one click", async () => {
    const { api, calls } = serverApi();
    const screen = await render(<Screen api={api} />);
    await page.getByRole("tab", { name: "Queue" }).click();
    await expect
      .element(screen.getByText("Deferred: Service unavailable"))
      .toBeVisible();
    expect(
      page.getByRole("button", { name: /Send now|Retry now/ }).elements(),
    ).toHaveLength(0);

    await page
      .getByRole("button", {
        name: "Bring forward the next attempt of the message from alice@cosmohpi.com",
      })
      .click();
    await page
      .getByRole("button", {
        name: "Delete the message from alice@cosmohpi.com",
      })
      .click();
    // The DELETE is held back behind "Undo"; leaving the page sends it.
    expect(calls).toEqual(["advance:q1"]);
    screen.unmount();
    expect(calls).toEqual(["advance:q1", "delete:q1"]);
  });

  const DELETE_SITES = [
    {
      site: "queue",
      tab: "Queue",
      button: "Delete the message from alice@cosmohpi.com",
      toast: "Message from alice@cosmohpi.com deleted",
      call: "delete:q1",
    },
    {
      site: "alias",
      tab: "Aliases and lists",
      button: "Delete alias postmaster@cosmohpi.com",
      toast: "Alias postmaster@cosmohpi.com deleted",
      call: "deleteAlias:u1/0",
    },
    {
      site: "group",
      tab: "Aliases and lists",
      button: "Delete group equipe@cosmohpi.com",
      toast: "Group equipe@cosmohpi.com deleted",
      call: "deleteGroup:g1",
    },
    {
      site: "list",
      tab: "Aliases and lists",
      button: "Delete list annonces@cosmohpi.com",
      toast: "List annonces@cosmohpi.com deleted",
      call: "deleteList:l1",
    },
  ];

  it.each(DELETE_SITES)(
    "$site: the row goes at once, Undo restores it with no DELETE, leaving the page sends exactly one",
    async ({ tab, button, toast, call }) => {
      // Arrange
      const { api, calls } = serverApi();
      const screen = await render(<Screen api={api} />);
      await page.getByRole("tab", { name: tab }).click();
      const trash = page.getByRole("button", { name: button });

      // Act
      await trash.click();

      // Assert: hidden, named toast, no dialog, nothing sent
      await expect.element(page.getByText(toast)).toBeVisible();
      await expect.element(trash).not.toBeInTheDocument();
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
      expect(calls).toEqual([]);

      // Act: Undo
      await page.getByRole("button", { name: "Undo" }).click();

      // Assert: restored, still nothing sent
      await expect.element(trash).toBeVisible();
      expect(calls).toEqual([]);

      // Act: delete again then leave the page
      await trash.click();
      await expect.element(trash).not.toBeInTheDocument();
      screen.unmount();

      // Assert: exactly one DELETE
      expect(calls).toEqual([call]);
    },
  );
});
