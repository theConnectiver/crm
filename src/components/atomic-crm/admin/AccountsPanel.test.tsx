import { HttpError, I18nContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { AdminApiContext, type AdminApi } from "./adminApi";
import {
  AccountsApiContext,
  type AccountsApi,
  type AdminAccount,
} from "./accountsApi";
import { AccountsPanel } from "./AccountsPanel";

const GB = 1024 ** 3;

const account = (over: Partial<AdminAccount>): AdminAccount => ({
  id: "x",
  name: "x",
  email: "x@exemple.fr",
  description: null,
  quotaBytes: null,
  usedBytes: 0,
  hasPassword: true,
  createdAt: "2026-11-29T10:00:00Z",
  adopted: true,
  role: "user",
  disabled: false,
  ...over,
});

type Created = Parameters<AccountsApi["create"]>[0];

/** An in-memory stand-in for the server routes: the real ones are tested in server/test. */
const fakeApi = (
  options: { failFirstList?: boolean; empty?: boolean } = {},
) => {
  let rows: AdminAccount[] = options.empty
    ? []
    : [
        account({
          id: "p1",
          email: "ev@exemple.fr",
          adopted: false,
          role: null,
          hasPassword: false,
        }),
        account({
          id: "p2",
          email: "em@exemple.fr",
          adopted: false,
          role: null,
        }),
        account({ id: "g", email: "admin@exemple.fr", role: "super-admin" }),
        account({
          id: "q",
          email: "quota@exemple.fr",
          quotaBytes: 4 * GB,
          usedBytes: GB,
        }),
      ];
  let listCalls = 0;
  const passwords: Record<string, string> = {};
  const removed: string[] = [];
  const created: Created[] = [];
  const api: AccountsApi = {
    list: async () => {
      listCalls += 1;
      if (options.failFirstList && listCalls === 1) {
        throw new HttpError("crm.errors.server", 500);
      }
      return rows;
    },
    create: async (json) => {
      created.push(json);
      const row = account({
        id: `n${rows.length}`,
        email: `${json.name}@exemple.fr`,
      });
      passwords[row.id] = json.password;
      rows = [...rows, row];
      return row;
    },
    adopt: async (ids) => {
      const targets = rows.filter(
        (r) => !r.adopted && (!ids || ids.includes(r.id)),
      );
      rows = rows.map((r) =>
        targets.includes(r) ? { ...r, adopted: true, role: "user" } : r,
      );
      return { adopted: targets, alreadyAdopted: [] };
    },
    update: async (id, patch) => {
      rows = rows.map((r) =>
        r.id === id ? { ...r, disabled: patch.disabled ?? r.disabled } : r,
      );
      return rows.find((r) => r.id === id)!;
    },
    setPassword: async (id, password) => {
      passwords[id] = password;
      rows = rows.map((r) => (r.id === id ? { ...r, hasPassword: true } : r));
      return null;
    },
    remove: async (id) => {
      removed.push(id);
      rows = rows.filter((r) => r.id !== id);
      return null;
    },
  };
  return { api, passwords, removed, created };
};

const adminApi = {
  listDomains: async () => [
    {
      id: "d1",
      name: "exemple.fr",
      description: null,
      enabled: true,
      aliases: [],
      createdAt: "2026-11-01T08:00:00Z",
    },
    {
      id: "d2",
      name: "autre.fr",
      description: null,
      enabled: true,
      aliases: [],
      createdAt: "2026-11-02T08:00:00Z",
    },
  ],
} as unknown as AdminApi;

const Screen = ({ api }: { api: AccountsApi }) => (
  <StoryWrapper data={{} as Partial<Db>} noRetry>
    <AdminApiContext.Provider value={adminApi}>
      <AccountsApiContext.Provider value={api}>
        <AccountsPanel />
      </AccountsApiContext.Provider>
    </AdminApiContext.Provider>
  </StoryWrapper>
);

const requiredCount = () =>
  document.body.innerText.split("Fill in this field.").length - 1;

describe("Accounts panel", () => {
  it("shows each account with an avatar initial, status badges, its role and a quota bar", async () => {
    // Arrange / Act
    const screen = await render(<Screen api={fakeApi().api} />);
    // Assert
    await expect.element(screen.getByText("ev@exemple.fr")).toBeVisible();
    await expect
      .element(screen.getByText("Not in the CRM yet").first())
      .toBeVisible();
    await expect.element(screen.getByText("No password")).toBeVisible();
    await expect.element(screen.getByText("Super-admin")).toBeVisible();
    await expect
      .element(screen.getByRole("progressbar", { name: "Quota used: 25%" }))
      .toBeInTheDocument();
    const initial = document.querySelector(
      '[data-slot="account-row"] [data-slot="avatar-fallback"]',
    );
    expect(initial?.textContent).toBe("E");
  });

  it("keeps no create form open, no native select and no greyed-out add button", async () => {
    const screen = await render(<Screen api={fakeApi().api} />);
    await expect.element(screen.getByText("ev@exemple.fr")).toBeVisible();

    expect(document.querySelector("form")).toBeNull();
    expect(document.querySelector("select")).toBeNull();
    await expect
      .element(page.getByRole("button", { name: "Create account" }))
      .toBeEnabled();
  });

  it("draws each account row 56 px high with a gap before the delete icon", async () => {
    const screen = await render(<Screen api={fakeApi().api} />);
    await expect.element(screen.getByText("ev@exemple.fr")).toBeVisible();

    const rows = Array.from(
      document.querySelectorAll<HTMLElement>('[data-slot="account-row"]'),
    );
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(Math.round(row.getBoundingClientRect().height)).toBe(56);
    }
    const trash = page
      .getByRole("button", { name: "Delete admin@exemple.fr" })
      .element() as HTMLElement;
    const before = trash.previousElementSibling as HTMLElement;
    const gap =
      trash.getBoundingClientRect().left - before.getBoundingClientRect().right;
    expect(gap).toBeGreaterThanOrEqual(12);
  });

  it("adopts the existing accounts in one click", async () => {
    const screen = await render(<Screen api={fakeApi().api} />);
    await page
      .getByRole("button", { name: "Adopt existing accounts (2)" })
      .click();
    await expect
      .element(screen.getByText("Not in the CRM yet"))
      .not.toBeInTheDocument();
  });

  it("opens the create sheet from the header plus and sends nothing on an empty submit", async () => {
    // Arrange
    const { api, created } = fakeApi();
    await render(<Screen api={api} />);
    // Act
    await page.getByRole("button", { name: "Create account" }).click();
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Save" }).click();
    // Assert: the name and the password are required, the domain defaults to the first one
    await expect.poll(requiredCount).toBe(2);
    expect(created).toEqual([]);
    await expect.element(page.getByRole("dialog")).toBeVisible();
  });

  it("creates an account from the sheet, picks the domain in a list box, then closes the sheet", async () => {
    // Arrange
    const { api, created } = fakeApi();
    const screen = await render(<Screen api={api} />);
    await page.getByRole("button", { name: "Create account" }).click();
    // Act
    await page.getByLabelText("Username (before the @)").fill("marie");
    await page.getByRole("combobox", { name: "Domain" }).click();
    await page.getByRole("option", { name: "autre.fr" }).click();
    await page.getByLabelText("Initial password").fill("Initial-Pass-9f3k");
    await page.getByRole("button", { name: "Save" }).click();
    // Assert
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect.element(screen.getByText("marie@exemple.fr")).toBeVisible();
    expect(created).toEqual([
      { name: "marie", domainId: "d2", password: "Initial-Pass-9f3k" },
    ]);
  });

  it("keeps the sheet open and sends nothing while the password has fewer than 15 characters", async () => {
    const { api, created } = fakeApi();
    await render(<Screen api={api} />);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByLabelText("Username (before the @)").fill("marie");
    await page.getByLabelText("Initial password").fill("Fourteen-chars");

    await expect
      .element(
        page.getByText("The password must be at least 15 characters long."),
      )
      .toBeVisible();
    await page.getByRole("button", { name: "Save" }).click();

    expect(created).toEqual([]);
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Save" }))
      .toBeEnabled();
  });

  it("clears what was typed when the sheet is closed", async () => {
    await render(<Screen api={fakeApi().api} />);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByLabelText("Username (before the @)").fill("marie");

    await page.getByRole("button", { name: "Close" }).click();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await page.getByRole("button", { name: "Create account" }).click();

    await expect
      .element(page.getByLabelText("Username (before the @)"))
      .toHaveValue("");
  });

  it("sets a password for an account without one", async () => {
    const { api, passwords } = fakeApi();
    const screen = await render(<Screen api={api} />);
    await page
      .getByRole("button", { name: "Set the password of ev@exemple.fr" })
      .click();
    await page.getByLabelText("New password").fill("Reset-Pass-7w1m");
    await page.getByRole("button", { name: "Save" }).click();
    await expect
      .element(screen.getByText("No password"))
      .not.toBeInTheDocument();
    expect(passwords).toEqual({ p1: "Reset-Pass-7w1m" });
  });

  it("shows the minimum length and sends nothing for a too short new password", async () => {
    const { api, passwords } = fakeApi();
    await render(<Screen api={api} />);
    await page
      .getByRole("button", { name: "Set the password of ev@exemple.fr" })
      .click();
    await page.getByLabelText("New password").fill("Fourteen-chars");
    await page.getByRole("button", { name: "Save" }).click();

    await expect
      .element(
        page.getByText("The password must be at least 15 characters long."),
      )
      .toBeVisible();
    expect(passwords).toEqual({});
  });

  it("disables an account with one click", async () => {
    const screen = await render(<Screen api={fakeApi().api} />);
    await page
      .getByRole("button", { name: "Disable admin@exemple.fr" })
      .click();
    await expect
      .element(screen.getByText("Disabled", { exact: true }))
      .toBeVisible();
  });

  it("shows the error state when the list cannot load, then the list after Try again", async () => {
    // Arrange
    const { api } = fakeApi({ failFirstList: true });
    const screen = await render(<Screen api={api} />);
    // Assert: the cause, no empty state
    await expect
      .element(
        page
          .getByRole("alert")
          .getByRole("heading", { name: "Cannot load the data" }),
      )
      .toBeVisible();
    await expect
      .element(screen.getByText("No accounts."))
      .not.toBeInTheDocument();
    // Act
    await page.getByRole("button", { name: "Try again" }).click();
    // Assert
    await expect.element(screen.getByText("ev@exemple.fr")).toBeVisible();
  });

  it("shows the empty state when there is no account", async () => {
    const screen = await render(<Screen api={fakeApi({ empty: true }).api} />);
    await expect.element(screen.getByText("No accounts.")).toBeVisible();
  });

  it("hides a deleted account at once behind an Undo toast: no dialog, no DELETE yet", async () => {
    // Arrange
    const { api, removed } = fakeApi();
    const screen = await render(<Screen api={api} />);
    // Act
    await page.getByRole("button", { name: "Delete em@exemple.fr" }).click();
    // Assert
    await expect
      .element(page.getByText("Account em@exemple.fr deleted"))
      .toBeVisible();
    await expect
      .element(screen.getByText("em@exemple.fr", { exact: true }))
      .not.toBeInTheDocument();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(removed).toEqual([]);
  });

  it("puts the account back and sends no DELETE when Undo is pressed", async () => {
    const { api, removed } = fakeApi();
    const screen = await render(<Screen api={api} />);
    await page.getByRole("button", { name: "Delete em@exemple.fr" }).click();

    await page.getByRole("button", { name: "Undo" }).click();

    await expect
      .element(screen.getByText("em@exemple.fr", { exact: true }))
      .toBeVisible();
    screen.unmount();
    expect(removed).toEqual([]);
  });

  it("sends exactly one DELETE when the page is left with the toast still up", async () => {
    const { api, removed } = fakeApi();
    const screen = await render(<Screen api={api} />);
    await page.getByRole("button", { name: "Delete em@exemple.fr" }).click();

    screen.unmount();

    expect(removed).toEqual(["p2"]);
  });
});

describe("Accounts panel in French", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("names the plus, the sheet, the fields and the required messages in French only", async () => {
    // Arrange
    const { api, created } = fakeApi();
    await render(
      <StoryWrapper data={{} as Partial<Db>} noRetry>
        <AdminApiContext.Provider value={adminApi}>
          <AccountsApiContext.Provider value={api}>
            <I18nContextProvider value={i18nProvider}>
              <AccountsPanel />
            </I18nContextProvider>
          </AccountsApiContext.Provider>
        </AdminApiContext.Provider>
      </StoryWrapper>,
    );
    // Act
    await page.getByRole("button", { name: "Créer le compte" }).click();
    await expect
      .element(page.getByRole("heading", { name: "Créer un compte" }))
      .toBeVisible();
    await expect
      .element(page.getByLabelText("Identifiant (avant le @)"))
      .toBeVisible();
    await page.getByRole("button", { name: "Enregistrer" }).click();
    // Assert
    await expect
      .poll(
        () => document.body.innerText.split("Renseignez ce champ.").length - 1,
      )
      .toBe(2);
    expect(created).toEqual([]);
    expect(document.body.innerText).not.toMatch(
      /Fill in this field|Create an account|Username/,
    );
  });

  it("reserves three rows at once and draws the skeleton only after 150 ms while the list loads", async () => {
    // Arrange: a list request that never answers
    const { api } = fakeApi();
    await render(
      <Screen api={{ ...api, list: () => new Promise(() => {}) }} />,
    );
    const root = () =>
      document.querySelector<HTMLElement>('[data-slot="loading-state"]')!;

    // Assert
    await expect.poll(() => root()).not.toBeNull();
    expect(root().style.height).toBe("168px");
    expect(root().querySelector('[data-slot="skeleton"]')).toBeNull();
    await expect
      .poll(() => root().querySelector('[data-slot="skeleton"]'))
      .not.toBeNull();
  });
});
