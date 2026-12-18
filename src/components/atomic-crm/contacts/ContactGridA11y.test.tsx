import { useState } from "react";
import { render } from "vitest-browser-react";
import { userEvent } from "vitest/browser";
import {
  ListContextProvider,
  ResourceContextProvider,
  useList,
  type GetListParams,
} from "ra-core";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import type { Contact } from "../types";
import { ContactList } from "./ContactList";
import { ContactListContent } from "./ContactListContent";
import {
  ContactViewsApiContext,
  type ContactViewsApi,
} from "./contactViewsApi";

// DS-3: the contacts table works by keyboard (sort, select, hide a column,
// density) and shows the shared empty and error states.

const contacts = [
  buildContact({
    id: 1,
    first_name: "Ada",
    last_name: "Lovelace",
    title: "CTO",
  }),
  buildContact({
    id: 2,
    first_name: "Grace",
    last_name: "Hopper",
    title: "Admiral",
  }),
];

const viewsApi: ContactViewsApi = {
  list: async () => [],
  create: async () => {
    throw new Error("not used in these tests");
  },
  remove: async () => undefined,
};

const Grid = ({ dataProvider }: { dataProvider?: object }) => {
  const [mount, setMount] = useState(0);
  return (
    <StoryWrapper data={{ contacts }} dataProvider={dataProvider} noRetry>
      <button onClick={() => setMount(mount + 1)}>remount list</button>
      <ContactViewsApiContext.Provider value={viewsApi}>
        <ResourceContextProvider value="contacts">
          <ContactList key={mount} />
        </ResourceContextProvider>
      </ContactViewsApiContext.Provider>
    </StoryWrapper>
  );
};

const sortOf = (container: HTMLElement, label: string) =>
  Array.from(container.querySelectorAll("thead th[aria-sort]"))
    .find((th) => th.textContent?.includes(label))
    ?.getAttribute("aria-sort");

describe("contact grid keyboard", () => {
  it("sorts a header with Enter then Space and updates aria-sort", async () => {
    const screen = await render(<Grid />);
    const headerButton = screen.getByRole("button", {
      name: "Sort by Job title",
    });
    await expect.element(headerButton).toBeInTheDocument();
    (headerButton.element() as HTMLElement).focus();

    await userEvent.keyboard("{Enter}");
    await expect
      .poll(() => sortOf(screen.container, "Job title"))
      .toBe("ascending");
    await userEvent.keyboard(" ");
    await expect
      .poll(() => sortOf(screen.container, "Job title"))
      .toBe("descending");
  });

  it("selects a row with Space on its checkbox and announces the count", async () => {
    const screen = await render(<Grid />);
    const checkbox = screen.getByRole("checkbox", {
      name: "Select Ada Lovelace",
    });
    await expect.element(checkbox).toBeInTheDocument();
    (checkbox.element() as HTMLElement).focus();
    await userEvent.keyboard(" ");

    await expect.element(checkbox).toBeChecked();
    await expect
      .element(screen.getByRole("status").filter({ hasText: "1" }))
      .toBeInTheDocument();
  });

  it("selects every row with Space on the header checkbox and clears them again", async () => {
    const screen = await render(<Grid />);
    const all = screen.getByRole("checkbox", { name: "Select all" });
    await expect.element(all).toBeInTheDocument();
    (all.element() as HTMLElement).focus();

    await userEvent.keyboard(" ");
    await expect
      .element(screen.getByRole("checkbox", { name: "Select Ada Lovelace" }))
      .toBeChecked();
    await expect
      .element(screen.getByRole("checkbox", { name: "Select Grace Hopper" }))
      .toBeChecked();

    await userEvent.keyboard(" ");
    await expect
      .element(screen.getByRole("checkbox", { name: "Select Ada Lovelace" }))
      .not.toBeChecked();
  });

  it("resizes a column with the arrow keys from its focused edge", async () => {
    const screen = await render(<Grid />);
    const edge = screen.getByRole("separator", {
      name: "Resize column Job title",
    });
    await expect.element(edge).toBeInTheDocument();
    const element = edge.element() as HTMLElement;
    const before = Number(element.getAttribute("aria-valuenow"));
    element.focus();

    await userEvent.keyboard("{ArrowRight}");
    await expect
      .poll(() => Number(element.getAttribute("aria-valuenow")))
      .toBeGreaterThan(before);
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    await expect
      .poll(() => Number(element.getAttribute("aria-valuenow")))
      .toBeLessThan(before);
  });

  it("removes a column when its box is unchecked from the keyboard", async () => {
    const screen = await render(<Grid />);
    await screen.getByRole("button", { name: "Columns" }).click();
    const box = screen.getByRole("checkbox", { name: "Job title" });
    (box.element() as HTMLElement).focus();
    await userEvent.keyboard(" ");

    await expect
      .poll(() => sortOf(screen.container, "Job title"))
      .toBeUndefined();
  });
});

describe("contact grid density", () => {
  it("switches to compact rows and keeps the choice after a remount", async () => {
    const screen = await render(<Grid />);
    const rowClass = () =>
      screen.container.querySelector("tbody tr")?.className ?? "";
    await expect.poll(rowClass).toContain("h-(--row-h)");

    await screen.getByRole("button", { name: "Compact rows" }).click();
    await expect.poll(rowClass).toContain("h-8");

    await screen.getByRole("button", { name: "remount list" }).click();
    await expect.poll(rowClass).toContain("h-8");
    await expect
      .element(screen.getByRole("button", { name: "Compact rows" }))
      .toHaveAttribute("aria-pressed", "true");
  });
});

const EmptyList = () => {
  const list = useList<Contact>({ data: [] });
  return (
    <ListContextProvider value={list}>
      <ContactListContent />
    </ListContextProvider>
  );
};

describe("contact grid states", () => {
  it("shows the empty state when the list holds no contact", async () => {
    const screen = await render(
      <StoryWrapper>
        <ResourceContextProvider value="contacts">
          <EmptyList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    await expect
      .poll(() => screen.container.querySelector('[data-slot="empty-state"]'))
      .not.toBeNull();
  });

  it("shows the error state when the query fails and loads the list on retry", async () => {
    // The screen also reads other resources (tags) through the same provider:
    // only the contacts query fails on its first call, the others are empty.
    let contactCalls = 0;
    const getList = async (resource: string, _params: GetListParams) => {
      if (resource !== "contacts") return { data: [], total: 0 };
      contactCalls += 1;
      if (contactCalls <= 1) throw new Error("boom");
      return { data: contacts, total: contacts.length };
    };
    const screen = await render(<Grid dataProvider={{ getList }} />);

    const retry = screen.getByRole("button", { name: "Try again" });
    await expect.element(screen.getByRole("alert")).toBeInTheDocument();
    await retry.click();

    await expect
      .element(screen.getByText("Ada Lovelace").first())
      .toBeInTheDocument();
  });
});
