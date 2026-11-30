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

    const heading = screen.getByRole("heading", { name: "Ada Lovelace" });
    await expect.element(heading).toBeVisible();
    await expect.element(heading).toHaveFocus();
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

  it("shows one focus outline on the list panel, carried by the container", async () => {
    const screen = await render(<Module />);
    const search = screen.getByRole("searchbox", {
      name: "Search for a contact",
    });
    await expect.element(search).toBeVisible();
    const row = screen.getByRole("button", { name: /Ada Lovelace/ });
    await expect.element(row).toBeVisible();
    const panel = search.element().closest("div.w-80") as HTMLElement;
    expect(getComputedStyle(panel).boxShadow).toBe("none");

    (search.element() as HTMLInputElement).focus();
    expect(getComputedStyle(panel).boxShadow).not.toBe("none");
    expect(getComputedStyle(search.element()).outlineStyle).toBe("none");

    (row.element() as HTMLElement).focus();
    expect(getComputedStyle(panel).boxShadow).not.toBe("none");
    expect(getComputedStyle(row.element()).boxShadow).toBe("none");
  });
});
