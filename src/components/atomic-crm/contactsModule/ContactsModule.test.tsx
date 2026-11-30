import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import { ContactsModule } from "./ContactsModule";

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

const Module = () => (
  <StoryWrapper data={data}>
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

    await expect
      .element(screen.getByRole("heading", { name: "Ada Lovelace" }))
      .toBeVisible();
    await expect
      .element(screen.getByText("ada@analytical.example"))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Open the CRM record" }))
      .toHaveAttribute("href", "/contacts/1/show");
  });

  it("narrows the list when searching by name", async () => {
    const screen = await render(<Module />);
    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();

    await page
      .getByRole("searchbox", { name: "Search by name or email" })
      .fill("hopper");

    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
    await expect
      .element(screen.getByText("Ada Lovelace"))
      .not.toBeInTheDocument();
  });

  it("says so when no contact matches", async () => {
    const screen = await render(<Module />);
    await page
      .getByRole("searchbox", { name: "Search by name or email" })
      .fill("zzzz");
    await expect.element(screen.getByText("No contact found")).toBeVisible();
  });
});
