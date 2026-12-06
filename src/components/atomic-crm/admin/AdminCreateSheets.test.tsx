import type { ReactNode } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import { AccountsApiContext, type AccountsApi } from "./accountsApi";
import type { AdminAccount } from "./accountsApi";
import { AdminApiContext, type AdminApi } from "./adminApi";
import { AliasesSection } from "./AliasesSection";
import { DomainsTab } from "./DomainsTab";
import { GroupsSection } from "./GroupsSection";
import { ListsSection } from "./ListsSection";
import {
  ServerApiContext,
  type GroupView,
  type ListView,
  type ServerApi,
} from "./serverApi";

const domain = {
  id: "b",
  name: "cosmohpi.com",
  description: null,
  enabled: true,
  aliases: [],
  createdAt: "2026-11-01T08:00:00Z",
};

const alice: AdminAccount = {
  id: "a1",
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
};

const group: GroupView = {
  id: "g1",
  name: "equipe",
  emailAddress: "equipe@cosmohpi.com",
  description: null,
  domainId: "b",
  createdAt: "2026-11-02T08:00:00Z",
  aliases: [],
  members: [],
};

const list: ListView = {
  id: "l1",
  name: "annonces",
  emailAddress: "annonces@cosmohpi.com",
  description: null,
  domainId: "b",
  recipients: ["bob@example.org"],
};

const Providers = ({
  admin,
  server,
  children,
}: {
  admin?: Partial<AdminApi>;
  server?: Partial<ServerApi>;
  children: ReactNode;
}) => (
  <StoryWrapper data={{} as Partial<Db>} noRetry>
    <AdminApiContext.Provider
      value={
        { listDomains: async () => [domain], ...admin } as unknown as AdminApi
      }
    >
      <AccountsApiContext.Provider
        value={{ list: async () => [alice] } as unknown as AccountsApi}
      >
        <ServerApiContext.Provider
          value={
            {
              accountAliases: async () => [],
              groups: async () => [],
              lists: async () => [],
              ...server,
            } as unknown as ServerApi
          }
        >
          {children}
        </ServerApiContext.Provider>
      </AccountsApiContext.Provider>
    </AdminApiContext.Provider>
  </StoryWrapper>
);

const domainChosen = () =>
  expect
    .element(page.getByRole("combobox", { name: "Domain" }))
    .toHaveTextContent("cosmohpi.com");

describe("Domain create sheet", () => {
  const renderTab = (admin: Partial<AdminApi>, onSelect = () => {}) =>
    render(
      <Providers admin={{ listDomains: async () => [], ...admin }}>
        <DomainsTab
          selected={null}
          tab="overview"
          onSelect={onSelect}
          onTab={() => {}}
        />
      </Providers>,
    );

  it("opens from the header plus and sends nothing on an empty submit", async () => {
    // Arrange
    const created: unknown[] = [];
    await renderTab({
      createDomain: async (json) => {
        created.push(json);
        return { ...domain, id: "n1", name: json.name };
      },
    });
    // Act
    await page.getByRole("button", { name: "Add domain" }).click();
    await page.getByRole("button", { name: "Save" }).click();
    // Assert
    await expect.element(page.getByText("Fill in this field.")).toBeVisible();
    expect(created).toEqual([]);
    await expect.element(page.getByRole("dialog")).toBeVisible();
  });

  it("creates the domain, selects it and closes the sheet", async () => {
    // Arrange
    const created: unknown[] = [];
    await renderTab({
      createDomain: async (json) => {
        created.push(json);
        return { ...domain, id: "n1", name: json.name };
      },
    });
    // Act
    await page.getByRole("button", { name: "Add domain" }).click();
    await page.getByLabelText("Domain name").fill("nouveau.fr");
    await page.getByRole("button", { name: "Save" }).click();
    // Assert
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(created).toEqual([{ name: "nouveau.fr" }]);
  });

  it("tells the parent which domain was created", async () => {
    const selected: (string | null)[] = [];
    await render(
      <Providers
        admin={{
          listDomains: async () => [],
          createDomain: async (json) => ({
            ...domain,
            id: "n1",
            name: json.name,
          }),
        }}
      >
        <DomainsTab
          selected={null}
          tab="overview"
          onSelect={(id) => selected.push(id)}
          onTab={() => {}}
        />
      </Providers>,
    );

    await page.getByRole("button", { name: "Add domain" }).click();
    await page.getByLabelText("Domain name").fill("nouveau.fr");
    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(selected).toEqual(["n1"]);
  });
});

describe("Alias create sheet", () => {
  it("sends nothing on an empty submit and shows the inline message", async () => {
    const added: unknown[] = [];
    await render(
      <Providers
        server={{
          addAlias: async (ownerId, json) => {
            added.push([ownerId, json]);
            return {} as never;
          },
        }}
      >
        <AliasesSection />
      </Providers>,
    );
    await expect.element(page.getByText("No alias.")).toBeVisible();

    await page.getByRole("button", { name: "Add the alias" }).click();
    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(page.getByText("Fill in this field.")).toBeVisible();
    expect(added).toEqual([]);
  });

  it("creates the alias for the chosen domain and owner, then closes the sheet", async () => {
    const added: unknown[] = [];
    await render(
      <Providers
        server={{
          addAlias: async (ownerId, json) => {
            added.push([ownerId, json]);
            return {} as never;
          },
        }}
      >
        <AliasesSection />
      </Providers>,
    );
    await expect.element(page.getByText("No alias.")).toBeVisible();

    await page.getByRole("button", { name: "Add the alias" }).click();
    await page.getByLabelText("New alias").fill("info");
    await domainChosen();
    await expect
      .element(page.getByRole("combobox", { name: "Delivered to" }))
      .toHaveTextContent("alice@cosmohpi.com");
    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(added).toEqual([["a1", { name: "info", domainId: "b" }]]);
  });
});

describe("Group create sheet", () => {
  it("sends nothing on an empty submit and shows the inline message", async () => {
    const created: unknown[] = [];
    await render(
      <Providers
        server={{
          createGroup: async (json) => {
            created.push(json);
            return group;
          },
        }}
      >
        <GroupsSection />
      </Providers>,
    );
    await expect.element(page.getByText("No group.")).toBeVisible();

    await page.getByRole("button", { name: "Create the group" }).click();
    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(page.getByText("Fill in this field.")).toBeVisible();
    expect(created).toEqual([]);
  });

  it("creates the group in the chosen domain, then closes the sheet", async () => {
    const created: unknown[] = [];
    await render(
      <Providers
        server={{
          createGroup: async (json) => {
            created.push(json);
            return group;
          },
        }}
      >
        <GroupsSection />
      </Providers>,
    );
    await expect.element(page.getByText("No group.")).toBeVisible();

    await page.getByRole("button", { name: "Create the group" }).click();
    await page.getByLabelText("New group").fill("equipe2");
    await domainChosen();
    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(created).toEqual([{ name: "equipe2", domainId: "b" }]);
  });
});

describe("Mailing list create sheet", () => {
  it("sends nothing on an empty submit and shows the inline message", async () => {
    const created: unknown[] = [];
    await render(
      <Providers
        server={{
          createList: async (json) => {
            created.push(json);
            return list;
          },
        }}
      >
        <ListsSection />
      </Providers>,
    );
    await expect.element(page.getByText("No mailing list.")).toBeVisible();

    await page.getByRole("button", { name: "Create the list" }).click();
    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(page.getByText("Fill in this field.")).toBeVisible();
    expect(created).toEqual([]);
  });

  it("creates the list with one recipient per typed line, then closes the sheet", async () => {
    const created: unknown[] = [];
    await render(
      <Providers
        server={{
          createList: async (json) => {
            created.push(json);
            return list;
          },
        }}
      >
        <ListsSection />
      </Providers>,
    );
    await expect.element(page.getByText("No mailing list.")).toBeVisible();

    await page.getByRole("button", { name: "Create the list" }).click();
    await page.getByLabelText("New list").fill("annonces2");
    await page
      .getByLabelText("Members, one per line")
      .fill("a@example.org\nb@example.org");
    await domainChosen();
    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(created).toEqual([
      {
        name: "annonces2",
        domainId: "b",
        recipients: ["a@example.org", "b@example.org"],
      },
    ]);
  });
});

describe("Aliases tab panels", () => {
  const renderAll = (added: string[] = []) =>
    render(
      <Providers
        server={{
          groups: async () => [group],
          lists: async () => [list],
          addRecipient: async (_id, address) => {
            added.push(address);
            return list;
          },
        }}
      >
        <AliasesSection />
        <GroupsSection />
        <ListsSection />
      </Providers>,
    );

  it("draws no native select and no greyed-out button, and keeps no create form open", async () => {
    await renderAll();
    await expect.element(page.getByText("equipe@cosmohpi.com")).toBeVisible();
    await expect
      .element(
        page.getByRole("combobox", {
          name: "Add a member to equipe@cosmohpi.com",
        }),
      )
      .toBeVisible();

    expect(document.querySelector("select")).toBeNull();
    expect(document.querySelectorAll("button:disabled")).toHaveLength(0);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    for (const name of [
      "Add the alias",
      "Create the group",
      "Create the list",
    ]) {
      await expect.element(page.getByRole("button", { name })).toBeEnabled();
    }
  });

  it("refuses an empty address when adding a member to a list and sends nothing", async () => {
    const added: string[] = [];
    await renderAll(added);
    await expect.element(page.getByText("annonces@cosmohpi.com")).toBeVisible();

    await page.getByRole("button", { name: "Add to the list" }).click();

    await expect.element(page.getByText("Fill in this field.")).toBeVisible();
    expect(added).toEqual([]);
  });
});
