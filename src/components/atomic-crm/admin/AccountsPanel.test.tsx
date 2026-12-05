import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import { AdminApiContext, type AdminApi } from "./adminApi";
import { AccountsApiContext, type AccountsApi } from "./accountsApi";
import type { AdminAccount } from "./accountsApi";
import { AccountsPanel } from "./AccountsPanel";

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

/** An in-memory stand-in for the server routes: the real ones are tested in server/test. */
const fakeApi = () => {
  let rows: AdminAccount[] = [
    account({
      id: "p1",
      email: "ev@exemple.fr",
      adopted: false,
      role: null,
      hasPassword: false,
    }),
    account({ id: "p2", email: "em@exemple.fr", adopted: false, role: null }),
    account({ id: "g", email: "admin@exemple.fr", role: "super-admin" }),
  ];
  const passwords: Record<string, string> = {};
  const removed: string[] = [];
  const api: AccountsApi = {
    list: async () => rows,
    create: async (json) => {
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
  return { api, passwords, removed };
};

const adminApi = {
  listDomains: async () => [
    {
      id: "b",
      name: "exemple.fr",
      description: null,
      enabled: true,
      aliases: [],
      createdAt: "2026-11-01T08:00:00Z",
    },
  ],
} as unknown as AdminApi;

const Screen = ({ api }: { api: AccountsApi }) => (
  <StoryWrapper data={{} as Partial<Db>}>
    <AdminApiContext.Provider value={adminApi}>
      <AccountsApiContext.Provider value={api}>
        <AccountsPanel />
      </AccountsApiContext.Provider>
    </AdminApiContext.Provider>
  </StoryWrapper>
);

describe("Accounts panel", () => {
  it("shows each account with its role and what is missing", async () => {
    const screen = await render(<Screen api={fakeApi().api} />);
    await expect.element(screen.getByText("ev@exemple.fr")).toBeVisible();
    await expect
      .element(screen.getByText(/not in the CRM yet · no password/))
      .toBeVisible();
    await expect.element(screen.getByText("Super-admin")).toBeVisible();
  });

  it("adopts the existing accounts in one click", async () => {
    const screen = await render(<Screen api={fakeApi().api} />);
    await page
      .getByRole("button", { name: "Adopt existing accounts (2)" })
      .click();
    await expect
      .element(screen.getByText(/not in the CRM yet/))
      .not.toBeInTheDocument();
  });

  it("creates an account with a password typed by the super-admin, then clears the field", async () => {
    const { api, passwords } = fakeApi();
    const screen = await render(<Screen api={api} />);
    await page.getByLabelText("Username (before the @)").fill("marie");
    await page.getByLabelText("Initial password").fill("Initial-Pass-9f3k");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect.element(screen.getByText("marie@exemple.fr")).toBeVisible();
    expect(Object.values(passwords)).toEqual(["Initial-Pass-9f3k"]);
    await expect
      .element(page.getByLabelText("Initial password"))
      .toHaveValue("");
  });

  it("shows the minimum length and keeps the button off while the password has fewer than 15 characters", async () => {
    const { api, passwords } = fakeApi();
    await render(<Screen api={api} />);
    await page.getByLabelText("Username (before the @)").fill("marie");
    await page.getByLabelText("Initial password").fill("Fourteen-chars");

    await expect
      .element(
        page.getByText("The password must be at least 15 characters long."),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Create account" }))
      .toBeDisabled();
    expect(passwords).toEqual({});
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
      .element(screen.getByText(/no password/))
      .not.toBeInTheDocument();
    expect(passwords).toEqual({ p1: "Reset-Pass-7w1m" });
  });

  it("disables an account with one click", async () => {
    const screen = await render(<Screen api={fakeApi().api} />);
    await page
      .getByRole("button", { name: "Disable admin@exemple.fr" })
      .click();
    await expect.element(screen.getByText(/disabled/)).toBeVisible();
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
