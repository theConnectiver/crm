import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import { ContactList } from "../contacts/ContactList";

const data = {
  users: [
    { id: 1, email: "alice@example.test", role: "super-admin" },
    { id: 2, email: "bob@example.test", role: "user" },
  ],
  organizations: [{ id: 1, name: "Initech" }],
  contacts: [
    {
      ...buildContact({ id: 1, first_name: "Ada", last_name: "Lovelace" }),
      owner_id: 1,
      owner_email: "alice@example.test",
      organization_id: 1,
      organization_name: "Initech",
      is_draft: 0,
    },
    {
      ...buildContact({ id: 2, first_name: "Grace", last_name: "Hopper" }),
      owner_id: 2,
      owner_email: "bob@example.test",
      organization_id: null,
      organization_name: null,
      is_draft: 1,
    },
  ],
} as unknown as Partial<Db>;

const ContactsPage = () => (
  <StoryWrapper data={data}>
    <ResourceContextProvider value="contacts">
      <ContactList />
    </ResourceContextProvider>
  </StoryWrapper>
);

describe("ownership in the contact list", () => {
  it("shows every contact by default with its owner, and flags a contact without organization as a draft", async () => {
    const screen = await render(<ContactsPage />);

    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
    // The organization and the owner are two columns of the row (grid look).
    const adaRow = screen.getByRole("row", { name: /Ada Lovelace/ });
    await expect
      .element(adaRow.getByRole("cell", { name: "Initech" }))
      .toBeVisible();
    await expect
      .element(adaRow.getByRole("cell", { name: "Alice" }))
      .toBeVisible();
    const graceRow = screen.getByRole("row", { name: /Grace Hopper/ });
    await expect
      .element(graceRow.getByRole("cell", { name: "Unassigned" }))
      .toBeVisible();
    await expect
      .element(graceRow.getByRole("cell", { name: "Bob" }))
      .toBeVisible();
  });

  it("narrows the list to one owner when the owner filter is picked", async () => {
    const screen = await render(<ContactsPage />);
    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();

    await page.getByRole("button", { name: "bob@example.test" }).click();

    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
    await expect
      .element(screen.getByText("Ada Lovelace"))
      .not.toBeInTheDocument();
  });

  it("lists only the drafts when the draft filter is picked", async () => {
    const screen = await render(<ContactsPage />);

    await page
      .getByRole("button", { name: "Unassigned (no organization)" })
      .click();

    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
    await expect
      .element(screen.getByText("Ada Lovelace"))
      .not.toBeInTheDocument();
  });

  it("offers only Me, not other users' e-mails, when the server returns just the caller's own row", async () => {
    const own = {
      ...data,
      users: [{ id: 1, email: "alice@example.test", role: "user" }],
    } as unknown as Partial<Db>;
    const screen = await render(
      <StoryWrapper
        data={own}
        authProvider={{
          getIdentity: async () => ({ id: "alice@example.test" }),
        }}
      >
        <ResourceContextProvider value="contacts">
          <ContactList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();

    await expect
      .element(page.getByRole("button", { name: "Me", exact: true }))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "bob@example.test" }))
      .not.toBeInTheDocument();
  });
});
