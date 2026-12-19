import React from "react";
import { render } from "vitest-browser-react";
import { userEvent } from "vitest/browser";
import { ListContextProvider, ResourceContextProvider, useList } from "ra-core";
import { ToggleFilterButton } from "@/components/admin/toggle-filter-button";
import { ContactListContent } from "./ContactListContent";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import { ContactList } from "./ContactList";
import {
  decodeFilters,
  decodeSort,
  encodeFilters,
  lockAxis,
  reorderColumns,
  sanitizeColumns,
  sanitizeWidths,
  toggleColumn,
  DEFAULT_COLUMN_WIDTHS,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  type ContactGridView,
} from "./contactGrid";
import {
  ContactViewsApiContext,
  type ContactViewsApi,
} from "./contactViewsApi";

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
    title: "Rear Admiral",
  }),
];

const memoryViewsApi = (initial: ContactGridView[] = []): ContactViewsApi => {
  let views = initial;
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

const Grid = ({ api = memoryViewsApi() }: { api?: ContactViewsApi }) => (
  <StoryWrapper data={{ contacts }}>
    <ContactViewsApiContext.Provider value={api}>
      <ResourceContextProvider value="contacts">
        <ContactList />
      </ResourceContextProvider>
    </ContactViewsApiContext.Provider>
  </StoryWrapper>
);

const headers = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("thead th")).map((th) =>
    th.textContent?.trim(),
  );

describe("contact grid helpers", () => {
  it("drops unknown and repeated columns and always keeps the name", () => {
    expect(sanitizeColumns(["title", "nope", "title", "owner"])).toEqual([
      "name",
      "title",
      "owner",
    ]);
    expect(sanitizeColumns("broken")).toEqual(["name"]);
  });

  it("moves a column to a new place and ignores a move that goes nowhere", () => {
    expect(reorderColumns(["name", "title", "owner"], 2, 1)).toEqual([
      "name",
      "owner",
      "title",
    ]);
    expect(reorderColumns(["name", "title", "owner"], 0, 2)).toEqual([
      "title",
      "owner",
      "name",
    ]);
    expect(reorderColumns(["name", "title"], 1, 1)).toEqual(["name", "title"]);
    expect(reorderColumns(["name", "title"], 0, 5)).toEqual(["name", "title"]);
  });

  it("keeps a stored width within bounds and falls back to the default for a bad value", () => {
    const widths = sanitizeWidths({
      title: 5000,
      owner: 3,
      name: 300.4,
      last_seen: "wide",
    });

    expect(widths.title).toBe(MAX_COLUMN_WIDTH);
    expect(widths.owner).toBe(MIN_COLUMN_WIDTH);
    expect(widths.name).toBe(300);
    expect(widths.last_seen).toBe(DEFAULT_COLUMN_WIDTHS.last_seen);
    expect(sanitizeWidths("broken")).toEqual(DEFAULT_COLUMN_WIDTHS);
  });

  it("slides a dragged item along one axis only", () => {
    const style = { transform: "translate(12px, -7.5px)" };

    expect(lockAxis(style, "x")?.transform).toBe("translate(12px, 0px)");
    expect(lockAxis(style, "y")?.transform).toBe("translate(0px, -7.5px)");
    expect(lockAxis(undefined, "x")).toBeUndefined();
  });

  it.each([
    ["owner_id", 7],
    ["nb_tasks@gt", 0],
    ["is_draft", 1],
  ])(
    "recalled %s filter is active: its toggle button clears it",
    async (key, value) => {
      const recalled = decodeFilters(encodeFilters({ [key]: value }));
      let current: Record<string, unknown> = recalled;
      const Probe = () => {
        const [filters, setFilters] = React.useState(recalled);
        current = filters;
        return (
          <ListContextProvider
            value={{ filterValues: filters, setFilters } as never}
          >
            <ToggleFilterButton label="Toggle" value={{ [key]: value }} />
          </ListContextProvider>
        );
      };
      const screen = await render(<Probe />);
      await screen.getByRole("button", { name: "Toggle" }).click();
      expect(current).toEqual({});
    },
  );

  it("hides and shows a column, but never the name", () => {
    expect(toggleColumn(["name", "title"], "title")).toEqual(["name"]);
    expect(toggleColumn(["name"], "owner")).toEqual(["name", "owner"]);
    expect(toggleColumn(["name", "title"], "name")).toEqual(["name", "title"]);
  });

  it("round-trips filters and sort through the text form of a saved view", () => {
    const filters = { q: "ada", "tags@cs": [1, 2], "owner_id@eq": 3 };
    expect(decodeFilters(encodeFilters(filters))).toEqual(filters);
    expect(decodeSort("last_seen:DESC")).toEqual({
      field: "last_seen",
      order: "DESC",
    });
    expect(decodeSort("garbage")).toBeUndefined();
  });
});

describe("contact grid inline edit", () => {
  it("saves a cell edited in place and shows the new value", async () => {
    const screen = await render(<Grid />);
    await screen.getByRole("button", { name: "Edit Job title: CTO" }).click();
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

  it("leaves the value unchanged when the edit is cancelled with Escape", async () => {
    const screen = await render(<Grid />);
    await screen.getByRole("button", { name: "Edit Job title: CTO" }).click();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Job title" }),
      "xyz",
    );
    await userEvent.keyboard("{Escape}");

    await expect
      .element(screen.getByRole("button", { name: "Edit Job title: CTO" }))
      .toBeVisible();
  });
});

describe("contact grid columns", () => {
  it("hides a column from the chooser", async () => {
    const screen = await render(<Grid />);
    await expect
      .poll(() => headers(screen.container))
      .toEqual(expect.arrayContaining(["Name", "Job title", "Company"]));

    await screen.getByRole("button", { name: "Columns" }).click();
    await screen.getByRole("checkbox", { name: "Job title" }).click();
    await expect
      .poll(() => headers(screen.container))
      .not.toContain("Job title");
  });
});

describe("contact grid saved views", () => {
  it("saves the current columns as a view, then recalls it after a change", async () => {
    const screen = await render(<Grid />);

    await screen.getByRole("button", { name: "Columns" }).click();
    await screen.getByRole("checkbox", { name: "Job title" }).click();
    await userEvent.keyboard("{Escape}");

    await screen.getByRole("button", { name: "Views" }).click();
    await userEvent.type(screen.getByLabelText("View name"), "Short");
    await screen.getByRole("button", { name: "Save view" }).click();
    await expect
      .element(screen.getByRole("button", { name: "Short" }))
      .toBeVisible();
    await userEvent.keyboard("{Escape}");

    await screen.getByRole("button", { name: "Columns" }).click();
    await screen.getByRole("checkbox", { name: "Job title" }).click();
    await expect.poll(() => headers(screen.container)).toContain("Job title");
    await userEvent.keyboard("{Escape}");

    await screen.getByRole("button", { name: "Views" }).click();
    await screen.getByRole("button", { name: "Short" }).click();
    await expect
      .poll(() => headers(screen.container))
      .not.toContain("Job title");
  });

  it("recalls a saved Today view on the new day after midnight", async () => {
    const api = memoryViewsApi();
    const screen = await render(<Grid api={api} />);
    await screen.getByRole("button", { name: "Today" }).click();
    await screen.getByRole("button", { name: "Views" }).click();
    await userEvent.type(screen.getByLabelText("View name"), "Fresh");
    await screen.getByRole("button", { name: "Save view" }).click();
    await expect
      .element(screen.getByRole("button", { name: "Fresh" }))
      .toBeVisible();

    const [saved] = await api.list();
    expect(saved.filters["last_seen@gte"]).toBe("@today");
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
    const recalled = decodeFilters(saved.filters, tomorrow);
    expect(recalled["last_seen@gte"]).not.toBe(
      decodeFilters(saved.filters)["last_seen@gte"],
    );
  });

  it("deletes a saved view without asking for a confirmation", async () => {
    const api = memoryViewsApi([
      { id: 1, name: "Old", filters: {}, sort: null, columns: null },
    ]);
    const screen = await render(<Grid api={api} />);
    await screen.getByRole("button", { name: "Views" }).click();
    await screen.getByRole("button", { name: "Delete view Old" }).click();
    await screen.getByRole("button", { name: "Confirm" }).click();

    await expect.element(screen.getByText("No saved view.")).toBeVisible();
  });
});

describe("contact grid one-surface rule (UA 3)", () => {
  const outlineWidth = (element: Element) =>
    parseFloat(getComputedStyle(element).outlineWidth);

  it("carries the focus outline of an edited cell on its container, never on the field", async () => {
    const screen = await render(<Grid />);
    await screen.getByRole("button", { name: "Edit Job title: CTO" }).click();
    const input = screen
      .getByRole("textbox", { name: "Job title" })
      .element() as HTMLInputElement;
    const container = screen.getByTestId("grid-cell-editor").element();

    input.focus();

    expect(outlineWidth(container)).toBeGreaterThanOrEqual(2);
    expect(getComputedStyle(input).outlineStyle).toBe("none");
    expect(getComputedStyle(input).boxShadow).toBe("none");
  });

  it("carries the focus outline of the view name on its container, never on the field", async () => {
    const screen = await render(<Grid />);
    await screen.getByRole("button", { name: "Views" }).click();
    const input = screen
      .getByLabelText("View name")
      .element() as HTMLInputElement;
    const container = input.parentElement as HTMLElement;

    input.blur();
    expect(outlineWidth(container)).toBe(0);
    input.focus();

    expect(outlineWidth(container)).toBeGreaterThanOrEqual(2);
    expect(getComputedStyle(input).outlineStyle).toBe("none");
  });
});

const thousand = Array.from({ length: 1000 }, (_, index) =>
  buildContact({
    id: index + 1,
    first_name: `First${index + 1}`,
    last_name: `Last${index + 1}`,
    title: `Title${index + 1}`,
  }),
);

const AllRows = () => {
  const list = useList({ data: thousand, perPage: 1000 });
  return (
    <ListContextProvider value={list}>
      <ContactListContent />
    </ListContextProvider>
  );
};

describe("contact grid with 1,000 rows", () => {
  it("renders every row and scrolls to the last one without a console or page error", async () => {
    const errors: string[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.message);
    window.addEventListener("error", onError);
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation((...args) => void errors.push(String(args[0])));

    const screen = await render(
      <StoryWrapper>
        <ResourceContextProvider value="contacts">
          <AllRows />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    await expect
      .poll(() => screen.container.querySelectorAll("tbody tr").length)
      .toBe(1000);

    const last = screen.getByText("First1000 Last1000");
    await last.element().scrollIntoView();
    await expect.element(last).toBeInViewport();

    window.removeEventListener("error", onError);
    expect(errors).toEqual([]);
    consoleError.mockRestore();
  });
});
