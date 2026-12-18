import { render } from "vitest-browser-react";
import { userEvent } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import { ContactList } from "./ContactList";
import {
  ContactViewsApiContext,
  type ContactViewsApi,
} from "./contactViewsApi";

// UI-28: the column header of the contacts table is dragged to move its column,
// clicked to sort the list and resized by its right edge; the chooser moves a
// column by drag and drop (no up and down buttons).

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

const viewsApi: ContactViewsApi = {
  list: async () => [],
  create: async () => {
    throw new Error("not used in these tests");
  },
  remove: async () => undefined,
};

const Grid = () => (
  <StoryWrapper data={{ contacts }}>
    <ContactViewsApiContext.Provider value={viewsApi}>
      <ResourceContextProvider value="contacts">
        <ContactList />
      </ResourceContextProvider>
    </ContactViewsApiContext.Provider>
  </StoryWrapper>
);

/** Labels of the sortable column headers, in the order of the table. */
const labels = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("thead th[aria-sort]")).map((th) =>
    th.textContent?.trim(),
  );

const firstRow = (container: HTMLElement) =>
  container.querySelector("tbody tr")?.textContent ?? "";

describe("contact grid company column", () => {
  it("shows the company name in the company column, and a dash without company", async () => {
    // Arrange: company names come with the contact rows (no companies loaded)
    const withCompany = {
      ...buildContact({ id: 1, first_name: "Ada", last_name: "Lovelace" }),
      company_id: 7,
      company_name: "Alabelle",
      organization_name: "Workspace Org",
    };
    const withoutCompany = {
      ...buildContact({ id: 2, first_name: "Grace", last_name: "Hopper" }),
      company_id: null,
      organization_name: "Workspace Org",
    };

    // Act
    const screen = await render(
      <StoryWrapper data={{ contacts: [withCompany, withoutCompany] }}>
        <ContactViewsApiContext.Provider value={viewsApi}>
          <ResourceContextProvider value="contacts">
            <ContactList />
          </ResourceContextProvider>
        </ContactViewsApiContext.Provider>
      </StoryWrapper>,
    );

    // Assert
    await expect
      .element(screen.getByRole("link", { name: "Alabelle" }))
      .toHaveAttribute("href", expect.stringContaining("/companies/7/show"));
    const companyIndex = Array.from(
      screen.container.querySelectorAll("thead th"),
    ).findIndex((th) => th.textContent?.trim() === "Company");
    const companyCell = (name: string) =>
      Array.from(screen.container.querySelectorAll("tbody tr"))
        .find((row) => row.textContent?.includes(name))
        ?.querySelectorAll("td, th")[companyIndex]?.textContent;
    expect(companyCell("Lovelace")).toBe("Alabelle");
    expect(companyCell("Hopper")).toBe("—");
  });
});

describe("contact grid owner column", () => {
  it("shows the owner display name, not the e-mail address", async () => {
    // Arrange
    const owned = {
      ...buildContact({ id: 1, first_name: "Ada", last_name: "Lovelace" }),
      owner_email: "marie.dupont@example.com",
    };

    // Act
    const screen = await render(
      <StoryWrapper data={{ contacts: [owned] }}>
        <ContactViewsApiContext.Provider value={viewsApi}>
          <ResourceContextProvider value="contacts">
            <ContactList />
          </ResourceContextProvider>
        </ContactViewsApiContext.Provider>
      </StoryWrapper>,
    );

    // Assert
    await expect
      .element(screen.getByText("Lovelace", { exact: false }).first())
      .toBeVisible();
    const ownerIndex = Array.from(
      screen.container.querySelectorAll("thead th"),
    ).findIndex((th) => th.textContent?.trim() === "Account manager");
    const cell = screen.container
      .querySelector("tbody tr")
      ?.querySelectorAll("td, th")[ownerIndex]?.textContent;
    expect(cell).toBe("Marie Dupont");
  });
});

describe("contact grid masked owner", () => {
  const ownerCell = async (extra: Record<string, unknown>) => {
    const screen = await render(
      <StoryWrapper
        data={{
          contacts: [
            {
              ...buildContact({
                id: 1,
                first_name: "Ada",
                last_name: "Lovelace",
              }),
              ...extra,
            },
          ],
        }}
      >
        <ContactViewsApiContext.Provider value={viewsApi}>
          <ResourceContextProvider value="contacts">
            <ContactList />
          </ResourceContextProvider>
        </ContactViewsApiContext.Provider>
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByText("Lovelace", { exact: false }).first())
      .toBeVisible();
    const index = Array.from(
      screen.container.querySelectorAll("thead th"),
    ).findIndex((th) => th.textContent?.trim() === "Account manager");
    return screen.container
      .querySelector("tbody tr")
      ?.querySelectorAll("td, th")[index]?.textContent;
  };

  it("shows a neutral label when the owner is set but its e-mail is hidden", async () => {
    expect(await ownerCell({ owner_id: 7, owner_email: null })).toBe(
      "Another user",
    );
  });

  it("keeps an empty cell for a contact with no owner", async () => {
    expect(await ownerCell({ owner_id: null, owner_email: null })).toBe("—");
  });
});

describe("contact grid company sort", () => {
  it("sorts the rows by company name when the company header is clicked", async () => {
    // Arrange: company order (Alpha, Zeta) is the reverse of last-name order
    // (Hopper, Lovelace), so sorting on the wrong field fails the test
    const rows = [
      {
        ...buildContact({ id: 1, first_name: "Grace", last_name: "Hopper" }),
        company_id: 1,
        company_name: "Zeta",
      },
      {
        ...buildContact({ id: 2, first_name: "Ada", last_name: "Lovelace" }),
        company_id: 2,
        company_name: "Alpha",
      },
    ];
    const screen = await render(
      <StoryWrapper data={{ contacts: rows }}>
        <ContactViewsApiContext.Provider value={viewsApi}>
          <ResourceContextProvider value="contacts">
            <ContactList />
          </ResourceContextProvider>
        </ContactViewsApiContext.Provider>
      </StoryWrapper>,
    );

    // Act
    await screen.getByRole("button", { name: "Sort by Company" }).click();

    // Assert
    await expect.poll(() => firstRow(screen.container)).toContain("Ada");
  });
});

describe("contact grid header", () => {
  it("sorts the rows when a header is clicked and reverses them on a second click", async () => {
    const screen = await render(<Grid />);
    const header = screen.getByRole("button", { name: "Sort by Job title" });

    await header.click();
    await expect
      .poll(
        () =>
          screen.container.querySelector('th[aria-sort="ascending"]')
            ?.textContent,
      )
      .toContain("Job title");
    await expect.poll(() => firstRow(screen.container)).toContain("Ada");

    await header.click();
    await expect
      .poll(
        () =>
          screen.container.querySelector('th[aria-sort="descending"]')
            ?.textContent,
      )
      .toContain("Job title");
    await expect.poll(() => firstRow(screen.container)).toContain("Grace");
  });

  it("sorts on Space without lifting the column, since the column menu reorders by keyboard", async () => {
    const screen = await render(<Grid />);
    const sortButton = screen.getByRole("button", {
      name: "Sort by Job title",
    });
    await expect.element(sortButton).toBeInTheDocument();
    (sortButton.element() as HTMLElement).focus();
    await userEvent.keyboard(" ");

    await expect
      .poll(
        () =>
          screen.container.querySelector('th[aria-sort="ascending"]')
            ?.textContent,
      )
      .toContain("Job title");
    await userEvent.keyboard("{ArrowRight}");
    expect(labels(screen.container).slice(0, 3)).toEqual([
      "Name",
      "Job title",
      "Company",
    ]);
  });

  it("widens a column when its right edge is dragged to the right", async () => {
    const screen = await render(<Grid />);
    const edge = screen.getByRole("separator", {
      name: "Resize column Job title",
    });
    await expect.element(edge).toBeInTheDocument();
    const cell = () => edge.element().closest("th") as HTMLElement;
    const before = cell().getBoundingClientRect().width;

    await userEvent.dragAndDrop(
      edge,
      screen.getByRole("button", { name: "Sort by Company" }),
    );

    await expect
      .poll(() => cell().getBoundingClientRect().width)
      .toBeGreaterThan(before);
  });
});

describe("contact grid width", () => {
  const table = (container: HTMLElement) =>
    container.querySelector("table") as HTMLElement;

  it("fills a container wider than the sum of the columns", async () => {
    const screen = await render(
      <div style={{ width: 3000 }}>
        <Grid />
      </div>,
    );
    await expect.element(screen.getByRole("table")).toBeInTheDocument();

    await expect
      .poll(() => table(screen.container).getBoundingClientRect().width)
      .toBeGreaterThan(2000);
  });

  it("keeps a horizontal scroll when the columns are wider than the container", async () => {
    const screen = await render(
      <div style={{ width: 1000 }}>
        <Grid />
      </div>,
    );
    await expect.element(screen.getByRole("table")).toBeInTheDocument();
    const scroller = table(screen.container).parentElement as HTMLElement;

    await expect
      .poll(() => scroller.scrollWidth)
      .toBeGreaterThan(scroller.clientWidth);
  });

  it("shows every header label in full at the 1280 px content width", async () => {
    // Arrange
    const screen = await render(
      <div style={{ width: 1280 }}>
        <Grid />
      </div>,
    );
    await expect.element(screen.getByRole("table")).toBeInTheDocument();

    // Act
    const spans = Array.from(
      screen.container.querySelectorAll<HTMLElement>(
        "thead th[aria-sort] span",
      ),
    );

    // Assert: no label is clipped or ellipsized
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) {
      expect(getComputedStyle(span).textOverflow).not.toBe("ellipsis");
      expect(span.scrollWidth, span.textContent ?? "").toBeLessThanOrEqual(
        span.clientWidth,
      );
    }
  });
});

describe("contact grid column chooser", () => {
  it("has no up and down buttons and moves a column that is dragged", async () => {
    const screen = await render(<Grid />);
    await screen.getByRole("button", { name: "Columns" }).click();

    await expect
      .element(
        screen.getByRole("button", { name: "Move column Account manager up" }),
      )
      .not.toBeInTheDocument();

    const handle = screen
      .getByRole("button", { name: "Move column Account manager" })
      .element() as HTMLElement;
    handle.focus();
    await userEvent.keyboard(" ");
    await userEvent.keyboard("{ArrowUp}");
    await userEvent.keyboard(" ");

    await expect
      .poll(() => labels(screen.container).slice(0, 4))
      .toEqual(["Name", "Job title", "Company", "Account manager"]);
  });
});
