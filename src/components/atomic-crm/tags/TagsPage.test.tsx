import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";

import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import { ContactList } from "../contacts/ContactList";
import { HubPage } from "../hub/HubPage";
import { TagsPage } from "./TagsPage";
import { TagCreateModal } from "./TagCreateModal";
import { colors } from "./colors";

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

  it("keeps the tag when the deletion is cancelled in the confirmation", async () => {
    const screen = await render(
      <StoryWrapper data={{ tags }}>
        <ResourceContextProvider value="tags">
          <TagsPage />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await screen.getByRole("button", { name: "Delete tag Prospect" }).click();
    await expect
      .element(screen.getByText("Delete the tag Prospect?"))
      .toBeVisible();
    await screen.getByRole("button", { name: "Cancel" }).click();

    await expect
      .poll(() => document.querySelector('[role="alertdialog"]'))
      .toBeNull();
    await expect.element(screen.getByText("Prospect")).toBeVisible();
  });

  it("deletes the tag only once the confirmation is accepted, and says how many contacts lose it", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          tags,
          contacts: [
            buildContact({ id: 1, tags: [tags[0].id] }),
            buildContact({ id: 2, tags: [tags[0].id] }),
          ],
        }}
      >
        <ResourceContextProvider value="tags">
          <TagsPage />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await screen.getByRole("button", { name: "Delete tag Prospect" }).click();
    await expect
      .element(screen.getByText("It will be removed from 2 contacts."))
      .toBeVisible();
    await expect.element(screen.getByText("Prospect").first()).toBeVisible();
    await screen.getByRole("button", { name: "Delete", exact: true }).click();

    await expect.poll(() => screen.getByText("Prospect").query()).toBeNull();
    await expect.element(screen.getByText("Client")).toBeVisible();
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
    await screen.getByRole("button", { name: "Delete", exact: true }).click();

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
        <HubPage resource="contacts" id={1} />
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

describe("Tags page rows (UI-25)", () => {
  const usageData = {
    tags: [
      { id: 1, name: "Prospect", color: "#fde2e4" },
      { id: 2, name: "Client", color: "#bcd4e6" },
      { id: 3, name: "Archive", color: "#dbe7e4" },
    ],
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
        tags: [1],
      }),
      buildContact({
        id: 3,
        first_name: "Alan",
        last_name: "Turing",
        tags: [2],
      }),
    ],
  };

  const renderPage = (data: Record<string, unknown> = usageData) =>
    render(
      <StoryWrapper data={data}>
        <ResourceContextProvider value="tags">
          <TagsPage />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

  const rowChip = (name: string) =>
    [
      ...document.querySelectorAll<HTMLElement>('ul [data-slot="tag-label"]'),
    ].find((chip) => chip.textContent === name);

  beforeAll(() => {
    page.viewport(1440, 900);
  });

  it("shows, on each row, how many contacts carry the tag", async () => {
    const screen = await renderPage();

    await expect
      .element(screen.getByRole("link", { name: "2 contacts" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "1 contact" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "0 contacts" }))
      .toBeVisible();
  });

  it("opens the contacts carrying the tag when its count is clicked", async () => {
    const screen = await renderPage();

    await screen.getByRole("link", { name: "2 contacts" }).click();

    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
    await expect.poll(() => screen.getByText("Alan Turing").query()).toBeNull();
  });

  it("draws each row with the same chip as the records: the tag colour behind black text", async () => {
    await renderPage();

    await expect.poll(() => rowChip("Client")).toBeDefined();
    const chip = rowChip("Client")!;
    expect(getComputedStyle(chip).backgroundColor).toBe("rgb(188, 212, 230)");
    expect(getComputedStyle(chip).color).toBe("rgb(0, 0, 0)");
  });

  it("renders the colour picked in the form on the row once saved", async () => {
    const screen = await renderPage();

    await screen.getByRole("button", { name: "Edit tag Client" }).click();
    await screen.getByRole("button", { name: "Color 10" }).click();
    await screen.getByRole("button", { name: "Save" }).click();

    await expect
      .poll(
        () =>
          rowChip("Client") &&
          getComputedStyle(rowChip("Client")!).backgroundColor,
      )
      .toBe("rgb(153, 193, 222)");
    expect(colors[9]).toBe("#99c1de");
  });

  it("renames a tag in place: the row shows the new name, with no duplicate and the same count", async () => {
    const screen = await renderPage();

    await screen.getByRole("button", { name: "Edit tag Prospect" }).click();
    await screen.getByLabelText("Tag name").fill("Lead");
    await screen.getByRole("button", { name: "Save" }).click();

    await expect.element(screen.getByText("Lead")).toBeVisible();
    await expect.poll(() => screen.getByText("Prospect").query()).toBeNull();
    expect(document.querySelectorAll("ul > li")).toHaveLength(3);
    await expect
      .element(screen.getByRole("link", { name: "2 contacts" }))
      .toBeVisible();
  });

  it("shows the empty state, with no row, when there is no tag", async () => {
    const screen = await renderPage({ tags: [] });

    await expect.element(screen.getByText("No tags yet.")).toBeVisible();
    expect(document.querySelector('[data-slot="empty-state"]')).not.toBeNull();
    expect(document.querySelector("ul > li")).toBeNull();
  });
});

describe("Tag form live preview (UI-25)", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  const preview = () =>
    document.querySelector<HTMLElement>(
      '[data-slot="tag-preview"] [data-slot="tag-label"]',
    )!;

  it("previews the name and the colour as they are typed and picked", async () => {
    const screen = await render(
      <StoryWrapper data={{ tags: [] }}>
        <TagCreateModal open onClose={() => {}} />
      </StoryWrapper>,
    );
    await expect.poll(() => preview()?.textContent).toBe("Your tag");

    await screen.getByLabelText("Tag name").fill("Lead");
    await expect.poll(() => preview().textContent).toBe("Lead");

    await screen.getByRole("button", { name: "Color 4" }).click();
    await expect
      .poll(() => getComputedStyle(preview()).backgroundColor)
      .toBe("rgb(250, 210, 225)");
  });
});

describe.each([360, 390, 430])("Tags page at %i px (UI-25)", (width) => {
  beforeAll(() => {
    page.viewport(width, 844);
  });
  afterAll(() => {
    page.viewport(1440, 900);
  });

  it("keeps every row control at 44 px or more and the list inside the screen, even with a very long name", async () => {
    const longName =
      "Une étiquette dont le nom est vraiment beaucoup trop long pour tenir sur une ligne de téléphone";
    const screen = await render(
      <StoryWrapper
        data={{
          tags: [{ id: 1, name: longName, color: "#99c1de" }],
          contacts: [buildContact({ id: 1, tags: [1] })],
        }}
      >
        <ResourceContextProvider value="tags">
          <TagsPage />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByRole("link", { name: "1 contact" }))
      .toBeVisible();

    const controls = [...document.querySelectorAll("ul a, ul button")];
    expect(controls).toHaveLength(3);
    for (const control of controls) {
      const box = control.getBoundingClientRect();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const list = document.querySelector("ul")!;
    expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth);
  });
});
