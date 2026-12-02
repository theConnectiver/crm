import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import { buildContact } from "@/test/StoryWrapper";
import { CreateForm } from "./DealInputs.stories";

const twoContacts = {
  companies: [{ id: 1, name: "Smith Corp", sales_id: 0 }],
  contacts: [
    buildContact({
      company_id: 1,
      first_name: "Ada",
      id: 1,
      last_name: "Lovelace",
    }),
    buildContact({
      company_id: 1,
      first_name: "Alan",
      id: 2,
      last_name: "Turing",
    }),
  ],
};

describe("DealInputs", () => {
  beforeAll(() => {
    page.viewport(1600, 900);
  });

  it("creates a contact missing from the list and selects it", async () => {
    const screen = await render(<CreateForm />);

    // pick the company first: the contact created from this form should inherit it
    await screen.getByRole("combobox", { name: /company/i }).click();
    await screen.getByRole("option", { name: /Smith Corp/ }).click();

    // the contacts field opens a search list over the form
    await screen.getByRole("combobox", { name: /contacts/i }).click();
    // the company popover may still be closing: target the contacts searchbox by role
    const contactInput = screen.getByRole("searchbox");
    await userEvent.type(contactInput, "Grace Hopper");

    // no contact matches, so creating one is the only option left
    await screen.getByRole("option", { name: /Create Grace Hopper/ }).click();

    // the creation form opens, prefilled from what was typed and from the deal
    const sheet = screen.getByRole("dialog");
    await expect
      .element(sheet.getByLabelText(/first name/i))
      .toHaveValue("Grace");
    await expect
      .element(sheet.getByLabelText(/last name/i))
      .toHaveValue("Hopper");
    await expect
      .element(sheet.getByRole("combobox", { name: /company/i }))
      .toHaveTextContent("Smith Corp");

    await sheet.getByRole("button", { name: /^save$/i }).click();

    // back on the deal form, the new contact is selected
    await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: /^Remove Grace Hopper$/ }))
      .toBeVisible();
  });

  it("rejects a closing date the database would refuse", async () => {
    const screen = await render(<CreateForm />);

    await screen.getByLabelText(/expected closing date/i).fill("20250-12-31");
    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect.element(screen.getByText("Invalid date")).toBeVisible();
  });

  it("does not offer to create a contact before anything is typed", async () => {
    const screen = await render(<CreateForm />);

    await screen.getByRole("combobox", { name: /contacts/i }).click();

    // the hint is shown instead, and cannot be selected
    const hint = screen.getByRole("option", {
      name: /Start typing to create a new contact/,
    });
    await expect.element(hint).toHaveAttribute("aria-disabled", "true");
  });

  it("picks, then removes, contacts with the keyboard alone and gives the focus back on Escape", async () => {
    const screen = await render(<CreateForm data={twoContacts} />);
    const field = screen.getByRole("combobox", { name: /contacts/i });

    // Enter opens the list, with the search box focused
    await expect.element(field).toBeVisible();
    field.element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByRole("listbox")).toBeVisible();
    await expect.element(screen.getByRole("searchbox")).toHaveFocus();

    // the arrows move the highlight (Turing is listed first), Enter picks it
    await expect
      .element(screen.getByRole("option", { name: /Lovelace/ }))
      .toBeVisible();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect
      .element(screen.getByRole("option", { name: /Lovelace/ }))
      .toHaveAttribute("aria-selected", "true");
    await expect
      .element(screen.getByRole("option", { name: /Turing/ }))
      .toHaveAttribute("aria-selected", "false");

    // Enter on a chosen option removes it again
    await userEvent.keyboard("{Enter}");
    await expect
      .element(screen.getByRole("option", { name: /Lovelace/ }))
      .toHaveAttribute("aria-selected", "false");

    // Escape closes the list and the focus is back on the field
    await userEvent.keyboard("{Escape}");
    await expect.element(screen.getByRole("listbox")).not.toBeInTheDocument();
    await expect.element(field).toHaveFocus();

    // Space opens it again
    await userEvent.keyboard(" ");
    await expect.element(screen.getByRole("listbox")).toBeVisible();
  });

  it("opens the contact list with the down arrow from the field", async () => {
    const screen = await render(<CreateForm data={twoContacts} />);
    const field = screen.getByRole("combobox", { name: /contacts/i });

    await expect.element(field).toBeVisible();
    field.element().focus();
    await userEvent.keyboard("{ArrowDown}");

    await expect.element(screen.getByRole("listbox")).toBeVisible();
    await expect.element(field).toHaveAttribute("aria-expanded", "true");
  });

  it("removes a chosen contact with its own button and keeps the focus in the field", async () => {
    const screen = await render(<CreateForm data={twoContacts} />);
    const field = screen.getByRole("combobox", { name: /contacts/i });

    await field.click();
    await screen.getByRole("option", { name: /Lovelace/ }).click();
    await screen.getByRole("option", { name: /Turing/ }).click();
    await userEvent.keyboard("{Escape}");

    const removeAda = screen.getByRole("button", {
      name: /^Remove Ada Lovelace$/,
    });
    await expect.element(removeAda).toBeVisible();
    await removeAda.click();

    await expect
      .element(screen.getByRole("button", { name: /^Remove Ada Lovelace$/ }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: /^Remove Alan Turing$/ }))
      .toBeVisible();
    await expect.element(field).toHaveFocus();
  });

  it("exposes one combobox, a multiselectable listbox and the whole value to assistive technology", async () => {
    const screen = await render(<CreateForm data={twoContacts} />);
    const field = screen.getByRole("combobox", { name: /contacts/i });

    await expect.element(field).toHaveAccessibleDescription(/Nothing selected/);

    await field.click();
    await screen.getByRole("option", { name: /Lovelace/ }).click();
    await screen.getByRole("option", { name: /Turing/ }).click();

    await expect
      .element(screen.getByRole("listbox"))
      .toHaveAttribute("aria-multiselectable", "true");
    await expect
      .element(field)
      .toHaveAccessibleDescription(/2 selected: Ada Lovelace, Alan Turing/);
    // the search box is not a second combobox
    expect(
      screen.getByRole("combobox", { name: /contacts/i }).elements(),
    ).toHaveLength(1);
    await expect.element(screen.getByRole("searchbox")).toBeVisible();
    expect(
      page.getByRole("combobox", { name: /search/i }).elements(),
    ).toHaveLength(0);
  });
});
