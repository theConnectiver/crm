import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { ResourceContextProvider } from "ra-core";
import { ContactList } from "./ContactList";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import {
  AdminAccountManagerFilter,
  DesktopEmpty,
  DesktopEmptyWithImportPage,
  DesktopSuccess,
  DesktopLoading,
  DesktopError,
  BulkTagButton,
  NonAdminAccountManagerFilter,
} from "./ContactList.stories";
import {
  MobileEmpty,
  MobileSuccess,
  MobileWithNameSearch,
} from "./ContactList.mobile.stories";

const successContacts = [
  buildContact({ first_name: "Ada", id: 1, last_name: "Lovelace" }),
  buildContact({ first_name: "Grace", id: 2, last_name: "Hopper" }),
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ContactList", () => {
  it("renders an invite to create the first contact when the app is empty", async () => {
    const screen = await render(<DesktopEmpty />);
    await expect
      .element(screen.getByRole("heading", { name: "No contacts found" }))
      .toBeInTheDocument();
    await expect
      .element(screen.getByText("It seems your contact list is empty."))
      .toBeVisible();
  });

  it("renders contacts in a list", async () => {
    const screen = await render(<DesktopSuccess />);

    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
    await expect
      .element(screen.getByRole("heading", { name: "No contacts found" }))
      .not.toBeInTheDocument();
  });

  it("filters the list to the contacts carrying the tag that is clicked (U30)", async () => {
    await page.viewport(1600, 900);
    const screen = await render(<BulkTagButton />);

    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();

    await screen.getByRole("button", { name: "VIP" }).click();

    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    await expect
      .element(screen.getByText("Grace Hopper"))
      .not.toBeInTheDocument();
  });

  it("moves the filters into a sheet and the rows into cards in a narrow box, with no sideways scroll (U24)", async () => {
    const screen = await render(
      <div style={{ width: 520 }}>
        <DesktopSuccess />
      </div>,
    );

    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Add filter" }))
      .toBeVisible();
    expect(screen.container.querySelector("table")).toBeNull();
    const root = document.documentElement;
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  });

  it("never renders the table layout first in a narrow box, so the page does not flicker", async () => {
    let tableWasAdded = false;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (
            node instanceof Element &&
            (node.matches("table") || node.querySelector("table"))
          ) {
            tableWasAdded = true;
          }
        });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const screen = await render(
      <div style={{ width: 520 }}>
        <DesktopSuccess />
      </div>,
    );

    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    observer.disconnect();
    expect(tableWasAdded).toBe(false);
  });

  /**
   * The desktop version doesn't show a skeleton yet
   */
  it.skip("renders a skeleton while loading", async () => {
    const screen = await render(<DesktopLoading />);

    await expect
      .poll(() => screen.container.querySelector('[data-slot="skeleton"]'))
      .not.toBeNull();
  });

  it("renders an error notification when loading contacts fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const screen = await render(<DesktopError />);

    await expect
      .element(screen.getByText("Error loading contacts"))
      .toBeVisible();
  });

  it("shows the error state with a retry, never a table, when a search fails after contacts were listed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let calls = 0;
    const screen = await render(
      <StoryWrapper
        dataProvider={{
          getList: async (resource) => {
            if (resource !== "contacts") return { data: [], total: 0 };
            calls += 1;
            if (calls > 1) throw new Error("Search failed");
            return { data: successContacts, total: 2 } as never;
          },
        }}
      >
        <ResourceContextProvider value="contacts">
          <ContactList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();

    await screen.getByRole("searchbox").fill("Ada");

    await expect.element(screen.getByText("Search failed")).toBeVisible();
    await expect
      .element(screen.getByRole("alert").getByRole("button"))
      .toBeVisible();
    expect(screen.container.querySelector("table")).toBeNull();
  });

  it("shows the bulk tag button only after selecting contacts", async () => {
    const screen = await render(<BulkTagButton />);

    await expect
      .element(screen.getByRole("button", { name: /^tag$/i }))
      .not.toBeInTheDocument();

    await expect
      .poll(() => getSelectionCheckboxes(screen.container).length)
      .toBe(2);

    const [selectionCheckbox] = getSelectionCheckboxes(screen.container);
    await selectionCheckbox.click();

    await expect
      .element(screen.getByRole("button", { name: /^tag$/i }))
      .toBeVisible();
  });

  it("adds an existing tag to selected contacts without duplicating it", async () => {
    const screen = await render(<BulkTagButton />);

    await expect
      .poll(() => getSelectionCheckboxes(screen.container).length)
      .toBe(2);

    const checkboxes = getSelectionCheckboxes(screen.container);
    await checkboxes[0].click();
    await checkboxes[1].click();

    await screen.getByRole("button", { name: /^tag$/i }).click();
    await screen.getByRole("button", { name: "VIP" }).click();

    await expect
      .element(screen.getByText("Tag added to 1 contact"))
      .toBeInTheDocument();
    await expect
      .poll(() => screen.getByText("VIP").all().length)
      .toBeGreaterThanOrEqual(2);
    // close the notification
    await screen
      .getByRole("button", { name: "Fermer la notification" })
      .click();
  });

  it("removes a tag from selected contacts when they all already have it", async () => {
    const screen = await render(<BulkTagButton />);

    await expect
      .poll(() => getSelectionCheckboxes(screen.container).length)
      .toBe(2);

    const checkboxes = getSelectionCheckboxes(screen.container);
    await checkboxes[0].click();
    await checkboxes[1].click();
    await screen.getByRole("button", { name: /^tag$/i }).click();
    await screen.getByRole("button", { name: "VIP" }).click();
    await expect
      .element(screen.getByText("Tag added to 1 contact"))
      .toBeInTheDocument();
    await screen
      .getByRole("button", { name: "Fermer la notification" })
      .click();

    await checkboxes[0].click();
    await checkboxes[1].click();
    await screen.getByRole("button", { name: /^tag$/i }).click();
    await screen.getByRole("button", { name: "VIP" }).click();

    await expect
      .element(screen.getByText("Tag removed from 2 contacts"))
      .toBeInTheDocument();
    await expect
      .poll(() => screen.getByRole("row").getByText("VIP").all().length)
      .toBe(0);
    await screen
      .getByRole("button", { name: "Fermer la notification" })
      .click();
  });

  it("creates a new tag inline and applies it to the full selected list", async () => {
    const screen = await render(<BulkTagButton />);

    await expect
      .poll(() => getSelectionCheckboxes(screen.container).length)
      .toBe(2);

    const checkboxes = getSelectionCheckboxes(screen.container);
    await checkboxes[0].click();
    await checkboxes[1].click();

    await screen.getByRole("button", { name: /^Tag$/ }).click();
    await screen.getByRole("button", { name: /Create new tag/ }).click();

    await expect
      .element(
        screen.getByText(
          "Create a new tag and apply it to the selected contacts.",
        ),
      )
      .toBeVisible();

    await screen.getByLabelText("Tag name").fill("Prospect");
    await screen.getByRole("button", { name: /^Save$/ }).click();

    await expect
      .element(screen.getByText("Tag added to 2 contacts"))
      .toBeInTheDocument();
    await expect.element(screen.getByText("Prospect").first()).toBeVisible();
    // close the notification
    await screen
      .getByRole("button", { name: "Fermer la notification" })
      .click();
  });

  it("imports contacts from the import page with contacts preselected", async () => {
    const screen = await render(<DesktopEmptyWithImportPage />);

    await screen.getByRole("link", { name: "Import CSV" }).click();

    await expect
      .element(screen.getByRole("heading", { level: 1, name: "Import data" }))
      .toBeVisible();
    await expect
      .poll(() => document.querySelector('input[type="file"]'))
      .toBeTruthy();
    const input =
      document.querySelector<HTMLInputElement>('input[type="file"]')!;
    await page.elementLocator(input).upload(
      new File(["first_name,last_name\nAda,Lovelace"], "contacts.csv", {
        type: "text/csv",
      }),
    );

    await expect
      .element(screen.getByText(/1 rows found \(Contacts\)\./))
      .toBeVisible();
    await expect
      .element(screen.getByRole("combobox", { name: "CSV file data" }))
      .toHaveTextContent("Contacts");
  });

  describe("account manager filter", () => {
    beforeAll(() => {
      page.viewport(1600, 900);
    });

    it("restricts the list to the contacts of the account manager an admin picks", async () => {
      const screen = await render(<AdminAccountManagerFilter />);

      await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
      await expect.element(screen.getByText("Grace Hopper")).toBeVisible();

      await screen
        .getByRole("button", { name: "mariecurie@atomic.dev" })
        .click();

      await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
      await expect
        .element(screen.getByText("Ada Lovelace"))
        .not.toBeInTheDocument();
    });

    it("brings every contact back when the admin untoggles the account manager", async () => {
      const screen = await render(<AdminAccountManagerFilter />);

      await screen
        .getByRole("button", { name: "mariecurie@atomic.dev" })
        .click();
      await expect
        .element(screen.getByText("Ada Lovelace"))
        .not.toBeInTheDocument();

      await screen
        .getByRole("button", { name: "mariecurie@atomic.dev" })
        .click();

      await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
      await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
    });

    it("keeps the current user out of the account manager list, offering only Me", async () => {
      const screen = await render(<AdminAccountManagerFilter />);

      await expect
        .element(screen.getByRole("button", { name: "Me" }))
        .toBeVisible();
      await expect
        .element(screen.getByRole("button", { name: "jane@atomic.dev" }))
        .not.toBeInTheDocument();
    });

    it("offers the other users to a user who is not an admin too, since everyone sees everything (D4)", async () => {
      const screen = await render(<NonAdminAccountManagerFilter />);

      await expect
        .element(screen.getByRole("button", { name: "Me" }))
        .toBeVisible();
      await expect
        .element(screen.getByRole("button", { name: "mariecurie@atomic.dev" }))
        .toBeVisible();
    });
  });

  describe("header on mobile", () => {
    beforeAll(() => {
      page.viewport(375, 667);
    });

    it("offers the same name search as the desktop, beside the filters (D03)", async () => {
      const screen = await render(<MobileSuccess />);

      await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
      await expect
        .element(screen.getByRole("button", { name: "Add filter" }))
        .toBeVisible();
      const search = screen.getByRole("searchbox", {
        name: "Search for a contact",
      });
      await expect.element(search).toBeVisible();
      expect(
        (search.element() as HTMLElement).getBoundingClientRect().height,
      ).toBeGreaterThanOrEqual(44);
    });

    it("keeps the Contacts title on screen when the list is empty", async () => {
      const screen = await render(<MobileEmpty />);

      // The loading state also has a title: wait for the empty state itself.
      await expect
        .element(screen.getByText("It seems your contact list is empty."))
        .toBeVisible();
      await expect
        .element(screen.getByRole("heading", { level: 1, name: "Contacts" }))
        .toBeVisible();
    });

    it("narrows the list as the name is typed (D03)", async () => {
      const screen = await render(<MobileSuccess />);

      await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
      await screen
        .getByRole("searchbox", { name: "Search for a contact" })
        .fill("Lovelace");

      await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
      await expect
        .element(screen.getByText("Grace Hopper"))
        .not.toBeInTheDocument();
    });

    it("shows a name search carried by the address in the box (D03)", async () => {
      const screen = await render(<MobileWithNameSearch />);

      await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
      await expect
        .element(
          screen.getByRole("searchbox", { name: "Search for a contact" }),
        )
        .toHaveValue("Lovelace");
    });
  });

  describe("account manager filter on mobile", () => {
    beforeAll(() => {
      // Under the `md` breakpoint, so ResponsiveFilters renders its sheet, but
      // still wide enough for the desktop list itself: production serves
      // <ContactListMobile> at phone widths, and this desktop list collapses its
      // name column to 0px there.
      page.viewport(700, 800);
    });

    it("picks an account manager from inside the filter sheet", async () => {
      const screen = await render(<AdminAccountManagerFilter />);

      await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();

      await screen.getByRole("button", { name: "Add filter" }).click();
      await screen
        .getByRole("button", { name: "mariecurie@atomic.dev" })
        .click();
      await screen.getByRole("button", { name: "Confirm" }).click();

      await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
      await expect
        .element(screen.getByText("Ada Lovelace"))
        .not.toBeInTheDocument();
    });
  });
});

const getSelectionCheckboxes = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('[data-slot="checkbox"]')).map(
    (element) => element as HTMLElement,
  );

describe("ContactList one-surface rule (UA 3)", () => {
  it("shows the focus outline on the search container, never on the native field", async () => {
    const screen = await render(<DesktopSuccess />);
    const search = screen.getByRole("searchbox", {
      name: "Search for a contact",
    });
    await expect.element(search).toBeVisible();
    const container = screen
      .getByTestId("contact-search")
      .element() as HTMLElement;
    const input = search.element() as HTMLInputElement;

    expect(parseFloat(getComputedStyle(container).outlineWidth)).toBe(0);

    input.focus();

    expect(
      parseFloat(getComputedStyle(container).outlineWidth),
    ).toBeGreaterThanOrEqual(2);
    expect(getComputedStyle(input).outlineStyle).toBe("none");
    expect(getComputedStyle(input).boxShadow).toBe("none");
  });

  it("lists contacts as table rows without a frame around the table", async () => {
    // The table needs a wide box; the previous describe left the viewport at 700.
    await page.viewport(1600, 900);
    const screen = await render(<DesktopSuccess />);
    const table = screen.getByRole("table", { name: "Contact list" });
    await expect.element(table).toBeVisible();
    const element = table.element() as HTMLElement;
    expect(getComputedStyle(element).boxShadow).toBe("none");
    expect(getComputedStyle(element).borderTopWidth).toBe("0px");
    expect(element.closest('[data-slot="card"]')).toBeNull();
  });
});

describe("contact selection on tablet and phone cards (owner rule: complete CRM)", () => {
  const exercise = async (
    screen: Awaited<ReturnType<typeof render>>,
    merge = true,
  ) => {
    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    const select = screen.getByRole("button", { name: "Select", exact: true });
    expect(
      (select.element() as HTMLElement).getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44);
    expect(screen.getByRole("checkbox").query()).toBeNull();

    await select.click();
    const boxes = screen.getByRole("checkbox");
    await expect.element(boxes.first()).toBeVisible();
    await boxes.first().click();
    await expect
      .element(screen.getByText("1 item selected", { exact: false }))
      .toBeVisible();
    for (const name of ["Tag", "Export", "Delete"]) {
      await expect
        .element(screen.getByRole("button", { name, exact: true }).last())
        .toBeVisible();
    }
    if (merge) {
      await expect
        .element(screen.getByRole("button", { name: "Merge", exact: true }))
        .toBeVisible();
    }

    await screen.getByRole("button", { name: "Select all" }).click();
    await expect
      .element(screen.getByText("2 items selected", { exact: false }))
      .toBeVisible();

    await screen.getByRole("button", { name: "Done selecting" }).click();
    expect(screen.getByRole("checkbox").query()).toBeNull();
    expect(
      screen.getByText("2 items selected", { exact: false }).query(),
    ).toBeNull();
  };

  it("selects cards and offers the bulk actions at 768 px", async () => {
    await page.viewport(768, 1024);
    const screen = await render(
      <div style={{ width: 700 }}>
        <DesktopSuccess />
      </div>,
    );
    await exercise(screen);
  });

  it("selects cards and offers the bulk actions at 390 px", async () => {
    await page.viewport(390, 844);
    const screen = await render(<MobileSuccess />);
    await exercise(screen);
  });

  it("opens the merge dialog for the selected card at 390 px", async () => {
    await page.viewport(390, 844);
    const screen = await render(<MobileSuccess />);
    await screen.getByRole("button", { name: "Select", exact: true }).click();
    await screen.getByRole("checkbox").first().click();
    await screen.getByRole("button", { name: "Merge", exact: true }).click();
    await expect
      .element(screen.getByRole("dialog", { name: "Merge Contact" }))
      .toBeVisible();
  });
});
