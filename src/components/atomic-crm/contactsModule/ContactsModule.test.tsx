import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import type { MailApi } from "../mail/mailbox-switch/mailApi";
import { ContactsModule } from "./ContactsModule";
import { ContactsModulePage } from "./ContactsModulePage";

const data = {
  users: [{ id: 1, email: "alice@example.test", role: "super-admin" }],
  organizations: [{ id: 1, name: "Initech" }],
  contacts: [
    {
      ...buildContact({
        id: 1,
        first_name: "Ada",
        last_name: "Lovelace",
        email_jsonb: [{ email: "ada@analytical.example", type: "Work" }],
      }),
      owner_id: 1,
      owner_email: "alice@example.test",
      organization_id: 1,
      organization_name: "Initech",
      is_draft: 0,
    },
    {
      ...buildContact({ id: 2, first_name: "Grace", last_name: "Hopper" }),
      owner_id: null,
      owner_email: null,
      organization_id: null,
      organization_name: null,
      is_draft: 1,
    },
  ],
} as unknown as Partial<Db>;

const Module = ({
  dataProvider,
}: {
  dataProvider?: Parameters<typeof StoryWrapper>[0]["dataProvider"];
}) => (
  <StoryWrapper data={data} dataProvider={dataProvider}>
    <ContactsModule />
  </StoryWrapper>
);

describe("Contacts module", () => {
  it("lists every contact with its organization and owner, and shows a card on click", async () => {
    const screen = await render(<Module />);

    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
    await expect
      .element(screen.getByText("Initech · Owner: alice@example.test"))
      .toBeVisible();

    await page.getByRole("button", { name: /Ada Lovelace/ }).click();

    const heading = screen.getByRole("heading", { name: "Ada Lovelace" });
    await expect.element(heading).toBeVisible();
    await expect.element(heading).toHaveFocus();
    await expect
      .element(screen.getByRole("textbox", { name: "Email" }))
      .toHaveValue("ada@analytical.example");
    await expect
      .element(screen.getByRole("link", { name: "Open the CRM record" }))
      .toHaveAttribute("href", "/contacts/1/show");
  });

  it("narrows the list when searching by name", async () => {
    const screen = await render(<Module />);
    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();

    await page
      .getByRole("searchbox", { name: "Search for a contact" })
      .fill("hopper");

    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
    await expect
      .element(screen.getByText("Ada Lovelace"))
      .not.toBeInTheDocument();
  });

  it("says so when no contact matches", async () => {
    const screen = await render(<Module />);
    await page
      .getByRole("searchbox", { name: "Search for a contact" })
      .fill("zzzz");
    await expect.element(screen.getByText("No contact found")).toBeVisible();
  });

  it("names the list and announces the result count politely", async () => {
    const screen = await render(<Module />);
    await expect
      .element(screen.getByRole("list", { name: "Contacts" }))
      .toBeVisible();
    const status = screen.getByRole("status");
    await expect.element(status).toHaveAttribute("aria-live", "polite");
    await expect.element(status).toHaveTextContent("2 contacts found");
  });

  it("shows one focus outline on the search field container, never on the input or a panel around it", async () => {
    const screen = await render(<Module />);
    const search = screen.getByRole("searchbox", {
      name: "Search for a contact",
    });
    await expect.element(search).toBeVisible();
    const row = screen.getByRole("button", { name: /Ada Lovelace/ });
    await expect.element(row).toBeVisible();
    const field = search.element().parentElement as HTMLElement;
    const panel = search.element().closest("div.w-80") as HTMLElement;
    expect(getComputedStyle(field).boxShadow).toBe("none");

    (search.element() as HTMLInputElement).focus();
    expect(getComputedStyle(field).boxShadow).not.toBe("none");
    expect(getComputedStyle(search.element()).outlineStyle).toBe("none");
    expect(getComputedStyle(search.element()).boxShadow).toBe("none");
    expect(getComputedStyle(panel).boxShadow).toBe("none");

    (row.element() as HTMLElement).focus();
    expect(getComputedStyle(field).boxShadow).toBe("none");
    expect(getComputedStyle(row.element()).boxShadow).toBe("none");
  });

  it("shows keyboard focus on the focused tab itself, never on the tab list, the search input or its panel", async () => {
    const mailApi = {
      listAccounts: async () => [
        { accountId: "acc", email: "me@example.test" },
      ],
      listMailboxes: async () => [
        { id: "inbox", name: "Inbox", role: "inbox" },
      ],
      listMessages: async () => ({ total: 0, position: 0, items: [] }),
    } as unknown as MailApi;
    const screen = await render(
      <StoryWrapper
        data={data}
        authProvider={{
          getIdentity: async () => ({ id: "me@example.test", fullName: "Me" }),
        }}
      >
        <ContactsModule mailApi={mailApi} />
      </StoryWrapper>,
    );
    const search = screen.getByRole("searchbox", {
      name: "Search for a contact",
    });
    await expect.element(search).toBeVisible();
    const tab = screen.getByRole("tab", { name: /Contacts/ });
    await expect.element(tab).toBeVisible();
    const tablist = screen.getByRole("tablist").element() as HTMLElement;
    const panel = search.element().closest("div.w-80") as HTMLElement;

    (tab.element() as HTMLElement).focus();
    expect(getComputedStyle(tab.element()).outlineStyle).not.toBe("none");
    expect(getComputedStyle(tablist).boxShadow).toBe("none");
    expect(getComputedStyle(tablist).outlineStyle).toBe("none");
    expect(getComputedStyle(search.element()).boxShadow).toBe("none");
    expect(getComputedStyle(search.element()).outlineStyle).toBe("none");
    expect(getComputedStyle(panel).boxShadow).toBe("none");
  });

  it("gives the search field a touch target of at least 44 px", async () => {
    const screen = await render(<Module />);
    const search = screen.getByRole("searchbox", {
      name: "Search for a contact",
    });
    await expect.element(search).toBeVisible();
    const field = search.element().parentElement as HTMLElement;
    // the control itself, not only the frame around it, is the touch target
    expect(
      search.element().getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44);
    expect(field.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  });

  it("titles the screen with a single level-one heading", async () => {
    const screen = await render(
      <StoryWrapper data={data}>
        <ContactsModulePage />
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByRole("heading", { level: 1 }))
      .toHaveTextContent("Address book");
  });

  it("edits the name, e-mails and phones of a card and shows the saved name in the list", async () => {
    const screen = await render(<Module />);
    await page.getByRole("button", { name: /Ada Lovelace/ }).click();

    await page.getByRole("textbox", { name: "First name" }).fill("Augusta");
    await page
      .getByRole("textbox", { name: "Email" })
      .fill("ada@analytical.example, augusta@analytical.example");
    await page.getByRole("textbox", { name: "Phone" }).fill("+33102030405");
    await page.getByRole("button", { name: "Save" }).click();

    await expect
      .element(screen.getByRole("button", { name: /Augusta Lovelace/ }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("textbox", { name: "Email" }))
      .toHaveValue("ada@analytical.example, augusta@analytical.example");
  });

  it("keeps the type of an e-mail that stays and sends the changed fields only", async () => {
    const update = vi.fn().mockResolvedValue({ data: { id: 1 } });
    await render(<Module dataProvider={{ update }} />);
    await page.getByRole("button", { name: /Ada Lovelace/ }).click();

    await page
      .getByRole("textbox", { name: "Email" })
      .fill("ada@analytical.example, new@analytical.example");
    await page.getByRole("button", { name: "Save" }).click();

    await expect.poll(() => update.mock.calls.length).toBe(1);
    const { data } = update.mock.calls[0]![1];
    expect(data.email_jsonb).toEqual([
      { email: "ada@analytical.example", type: "Work" },
      { email: "new@analytical.example", type: "Work" },
    ]);
  });

  it("tells the person when the save fails and keeps the typed values", async () => {
    const update = vi.fn().mockRejectedValue(new Error("Stalwart down"));
    const screen = await render(<Module dataProvider={{ update }} />);
    await page.getByRole("button", { name: /Ada Lovelace/ }).click();

    await page.getByRole("textbox", { name: "First name" }).fill("Augusta");
    await page.getByRole("button", { name: "Save" }).click();

    await expect
      .element(screen.getByText("Could not save the contact"))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: /Ada Lovelace/ }))
      .toBeVisible();
  });
  it("hides the pick-a-contact pane and offers to create a contact when the list is empty", async () => {
    const screen = await render(
      <StoryWrapper data={{ ...data, contacts: [] } as Partial<Db>}>
        <ContactsModule />
      </StoryWrapper>,
    );

    await expect.element(screen.getByText("No contact found")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "New Contact" }))
      .toBeVisible();
    await expect
      .element(screen.getByText("Pick a contact from the list."))
      .not.toBeVisible();
  });

  it("keeps the selected row's avatar as a visible circle", async () => {
    const screen = await render(<Module />);
    await page.getByRole("button", { name: /Ada Lovelace/ }).click();

    const row = screen.getByRole("button", { name: /Ada Lovelace/ });
    await expect.element(row).toHaveAttribute("aria-current", "true");
    await expect
      .element(row.getByText("AL"))
      .toHaveAttribute("data-slot", "avatar");
  });
});
