import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import type { Contact } from "../types";
import { ContactListMobile } from "./ContactList";
import { encodeFilters, type ContactGridView } from "./contactGrid";
import {
  ContactViewsApiContext,
  type ContactViewsApi,
} from "./contactViewsApi";

// The contact grid features on a phone (UX-ContactsGrid-Mobile): saved views,
// displayed fields and quick edit, on the card list.

const contacts = [
  buildContact({
    id: 1,
    first_name: "Ada",
    last_name: "Lovelace",
    title: "CTO",
  }),
];

const memoryViewsApi = (): ContactViewsApi => {
  let views: ContactGridView[] = [];
  return {
    list: async () => views,
    create: async (name, state) => {
      const view = {
        id: views.length + 1,
        name,
        filters: encodeFilters(state.filters),
        sort: `${state.sort.field}:${state.sort.order}`,
        columns: state.columns,
      };
      views = [...views, view];
      return view;
    },
    remove: async (id) => {
      views = views.filter((view) => view.id !== id);
    },
  };
};

const Phone = () => (
  <StoryWrapper data={{ contacts }}>
    <ContactViewsApiContext.Provider value={memoryViewsApi()}>
      <ResourceContextProvider value="contacts">
        <ContactListMobile />
      </ResourceContextProvider>
    </ContactViewsApiContext.Provider>
  </StoryWrapper>
);

const height = (element: Element) => element.getBoundingClientRect().height;

describe("contact cards on a phone", () => {
  beforeAll(() => {
    page.viewport(390, 844);
  });

  it("edits a job title in place from the card with a 44 px target", async () => {
    const screen = await render(<Phone />);
    const edit = screen.getByRole("button", { name: "Edit Job title: CTO" });
    await expect.element(edit).toBeVisible();
    expect(height(edit.element())).toBeGreaterThanOrEqual(44);

    await edit.click();
    const input = screen.getByRole("textbox", { name: "Job title" });
    await userEvent.clear(input);
    await userEvent.type(input, "Chief engineer");
    await userEvent.keyboard("{Enter}");

    await expect
      .element(
        screen.getByRole("button", { name: "Edit Job title: Chief engineer" }),
      )
      .toBeVisible();
  });

  it("shows and hides a field of the cards from the fields sheet", async () => {
    const screen = await render(<Phone />);
    const fields = screen.getByRole("button", { name: "Fields" });
    expect(height(fields.element())).toBeGreaterThanOrEqual(44);
    await fields.click();
    await screen.getByRole("checkbox", { name: "Job title" }).click();
    await screen.getByRole("button", { name: "Close" }).click();

    await expect
      .element(screen.getByRole("button", { name: "Edit Job title: CTO" }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
  });

  it("keeps the fields sheet at 85% of the viewport height with no extra padding", async () => {
    const screen = await render(<Phone />);
    await screen.getByRole("button", { name: "Fields" }).click();

    const sheet = document.querySelector<HTMLElement>(
      "[data-slot=sheet-content]",
    )!;
    await expect
      .element(screen.getByRole("checkbox", { name: "Job title" }))
      .toBeVisible();
    const style = getComputedStyle(sheet);
    expect(parseFloat(style.maxHeight)).toBeCloseTo(844 * 0.85, 0);
    expect(style.paddingBottom).toBe("0px");
    expect(style.borderTopLeftRadius).toBe("0px");
  });

  it("saves, recalls and deletes a view from the views sheet", async () => {
    const screen = await render(<Phone />);
    await screen.getByRole("button", { name: "Views" }).click();
    await userEvent.type(screen.getByLabelText("View name"), "Short");
    await screen.getByRole("button", { name: "Save view" }).click();
    await expect
      .element(screen.getByRole("button", { name: "Short", exact: true }))
      .toBeVisible();
    await screen.getByRole("button", { name: "Delete view Short" }).click();
    await screen.getByRole("button", { name: "Confirm" }).click();
    await expect.element(screen.getByText("No saved view.")).toBeVisible();
  });

  it("carries the focus outline of the view name on its container (UA 3)", async () => {
    const screen = await render(<Phone />);
    await screen.getByRole("button", { name: "Views" }).click();
    const input = screen
      .getByLabelText("View name")
      .element() as HTMLInputElement;
    const container = input.parentElement as HTMLElement;

    input.blur();
    expect(parseFloat(getComputedStyle(container).outlineWidth)).toBe(0);
    input.focus();

    expect(
      parseFloat(getComputedStyle(container).outlineWidth),
    ).toBeGreaterThanOrEqual(2);
    expect(getComputedStyle(input).outlineStyle).toBe("none");
  });

  it("leaves out what a card has nothing to say about, such as the draft label (D07)", async () => {
    const Drafts = () => (
      <StoryWrapper
        data={{
          contacts: [
            {
              ...buildContact({ id: 1, first_name: "Ada" }),
              is_draft: 1,
            } as Contact,
            {
              ...buildContact({ id: 2, first_name: "Grace" }),
              company_id: 7,
              company_name: "Navy",
            } as Contact,
          ],
        }}
      >
        <ResourceContextProvider value="contacts">
          <ContactListMobile />
        </ResourceContextProvider>
      </StoryWrapper>
    );
    const screen = await render(<Drafts />);

    await expect.element(screen.getByText("Navy")).toBeVisible();
    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    await expect
      .element(screen.getByText("Unassigned"))
      .not.toBeInTheDocument();
  });

  it("never lets a status tooltip widen the page at 360 px (D04)", async () => {
    page.viewport(360, 780);
    const Edge = () => (
      <StoryWrapper
        data={{
          contacts: [
            buildContact({ id: 1, first_name: "Ada", status: "in-contract" }),
          ],
        }}
      >
        <ResourceContextProvider value="contacts">
          <ContactListMobile />
        </ResourceContextProvider>
      </StoryWrapper>
    );
    const screen = await render(<Edge />);

    // Without the "Last seen" field the status dot sits at the card's right edge.
    await screen.getByRole("button", { name: "Fields" }).click();
    await screen.getByRole("checkbox", { name: "Last seen" }).click();
    await screen.getByRole("button", { name: "Close" }).click();

    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    const root = document.documentElement;
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  });
});
