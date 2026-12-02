import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";

import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import { ContactList } from "../contacts/ContactList";
import { ContactShow } from "../contacts/ContactShow";
import { TagsPage } from "./TagsPage";
import { TagCreateModal } from "./TagCreateModal";

const tags = [
  { id: 1, name: "Prospect", color: "#fde2e4" },
  { id: 2, name: "Client", color: "#bcd4e6" },
];

describe("TagsPage", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  it("lists each tag with its edit and delete actions", async () => {
    const screen = await render(
      <StoryWrapper data={{ tags }}>
        <ResourceContextProvider value="tags">
          <TagsPage />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await expect.element(screen.getByText("Prospect")).toBeVisible();
    await expect.element(screen.getByText("Client")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Edit tag Client" }))
      .toBeVisible();
  });

  it("deletes a tag at once, without asking for confirmation", async () => {
    const screen = await render(
      <StoryWrapper data={{ tags }}>
        <ResourceContextProvider value="tags">
          <TagsPage />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await screen.getByRole("button", { name: "Delete tag Prospect" }).click();

    await expect.poll(() => screen.getByText("Prospect").query()).toBeNull();
    await expect.element(screen.getByText("Client")).toBeVisible();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it("offers to undo a deletion: the notice has an Undo action that brings the tag back", async () => {
    const screen = await render(
      <StoryWrapper data={{ tags }}>
        <ResourceContextProvider value="tags">
          <TagsPage />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await screen.getByRole("button", { name: "Delete tag Prospect" }).click();

    await expect.element(screen.getByText("Tag deleted")).toBeVisible();
    await screen.getByRole("button", { name: "Undo" }).click();
    await expect.element(screen.getByText("Prospect")).toBeVisible();
  });

  it("carries the focus outline of the name field on its container", async () => {
    const screen = await render(
      <StoryWrapper data={{ tags: [] }}>
        <TagCreateModal open onClose={() => {}} />
      </StoryWrapper>,
    );

    await screen.getByLabelText("Tag name").click();

    const input = document.activeElement as HTMLInputElement;
    const container = input.closest<HTMLElement>(".focus-within\\:outline-2")!;
    expect(getComputedStyle(container).outlineWidth).toBe("2px");
    expect(getComputedStyle(input).outlineWidth).toBe("0px");
  });
});

describe("Tag drawer on a phone", () => {
  beforeAll(() => {
    page.viewport(390, 780);
  });
  afterAll(() => {
    page.viewport(1440, 900);
  });

  it("starts the create drawer at the top on a phone, with no gap under the title", async () => {
    const screen = await render(
      <StoryWrapper data={{ tags: [] }}>
        <TagCreateModal open onClose={() => {}} />
      </StoryWrapper>,
    );
    const title = screen.getByRole("heading", { name: "Create a new tag" });
    await expect.element(title).toBeVisible();

    const gap =
      screen.getByLabelText("Tag name").element().getBoundingClientRect().top -
      title.element().getBoundingClientRect().bottom;
    expect(gap).toBeLessThan(80);
  });
});

describe("Tags on contacts", () => {
  const data = {
    tags: [{ id: 1, name: "VIP", color: "#A5B4FC" }],
    contacts: [
      buildContact({
        id: 1,
        first_name: "Ada",
        last_name: "Lovelace",
        tags: [1],
      }),
      buildContact({
        id: 2,
        first_name: "Grace",
        last_name: "Hopper",
        tags: [],
      }),
    ],
  };

  it("shows a tag put on a contact in the contact record", async () => {
    const screen = await render(
      <StoryWrapper data={data}>
        <ContactShow resource="contacts" id={1} />
      </StoryWrapper>,
    );

    await expect.element(screen.getByText("VIP").first()).toBeVisible();
  });

  it("filters the contact list to the contacts that carry the tag", async () => {
    const screen = await render(
      <StoryWrapper data={data}>
        <ResourceContextProvider value="contacts">
          <ContactList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();

    await screen.getByText("VIP").first().click();

    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    await expect
      .poll(() => screen.getByText("Grace Hopper").query())
      .toBeNull();
  });
});
