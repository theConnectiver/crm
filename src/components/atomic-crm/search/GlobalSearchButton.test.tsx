import { page, userEvent } from "vitest/browser";
import { type ComponentProps } from "react";
import { useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { onlineManager } from "@tanstack/react-query";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";

import { GlobalSearchButton, GlobalSearchDialog } from "./GlobalSearchButton";

const PLACEHOLDER = "Search Cosmo";

const data = {
  companies: [
    { id: 1, name: "Boulangerie Martin", sector: "Food" },
    { id: 2, name: "Acme Corp", sector: "Tech" },
  ],
  contacts: [
    buildContact({ company_id: 1, company_name: "Boulangerie Martin", id: 1 }),
  ],
  contact_notes: [
    {
      contact_id: 1,
      date: "2025-02-01T10:00:00.000Z",
      id: 1,
      sales_id: 0,
      status: "warm",
      text: "Called about the sourdough contract",
    },
  ],
  deals: [
    {
      company_id: 1,
      created_at: "2025-01-05T10:00:00.000Z",
      description: "sourdough supply",
      id: 1,
      name: "Live sourdough deal",
      stage: "opportunity",
    },
    {
      archived_at: "2025-01-20T10:00:00.000Z",
      company_id: 1,
      created_at: "2025-01-06T10:00:00.000Z",
      id: 2,
      name: "Archived sourdough deal",
      stage: "lost",
    },
  ],
  tasks: [
    {
      contact_id: 1,
      created_at: "2025-01-10T10:00:00.000Z",
      due_date: "2027-01-01T10:00:00.000Z",
      id: 1,
      sales_id: 0,
      text: "Chase the sourdough quote",
      type: "Call",
    },
    {
      contact_id: 1,
      created_at: "2025-01-11T10:00:00.000Z",
      done_date: "2025-01-12T10:00:00.000Z",
      due_date: "2025-01-15T10:00:00.000Z",
      id: 2,
      sales_id: 0,
      text: "Finished sourdough task",
      type: "Call",
    },
  ],
} as any;

// Every record on id 0, the id the FakeRest generators start from.
const zeroIdData = {
  companies: [{ id: 0, name: "Zero Corp", sector: "Food" }],
  contacts: [buildContact({ company_id: 0, company_name: "Zero Corp", id: 0 })],
  contact_notes: [
    {
      contact_id: 0,
      date: "2025-02-01T10:00:00.000Z",
      id: 0,
      sales_id: 0,
      status: "warm",
      text: "Note on the zeroth contact about sourdough",
    },
  ],
  deals: [
    {
      company_id: 0,
      created_at: "2025-01-05T10:00:00.000Z",
      id: 0,
      name: "Deal zero for sourdough",
      stage: "opportunity",
    },
  ],
} as any;

const Dialog = ({
  open = true,
  data: db = data,
  dataProvider,
}: {
  open?: boolean;
  data?: ComponentProps<typeof StoryWrapper>["data"];
  dataProvider?: ComponentProps<typeof StoryWrapper>["dataProvider"];
}) => (
  <StoryWrapper data={db} dataProvider={dataProvider}>
    <GlobalSearchDialog open={open} onOpenChange={() => {}} />
  </StoryWrapper>
);

describe("GlobalSearchDialog", () => {
  // The dialog reads useIsMobile, and the layouts expose different resources,
  // so the viewport is part of the arrangement in every test below.
  beforeEach(async () => {
    await page.viewport(1600, 900);
  });

  it("puts nothing in the document while closed", async () => {
    const screen = await render(<Dialog open={false} />);

    // The dialog's accessible description mentions every searchable resource,
    // so leaking it into a closed dialog breaks text queries app-wide.
    await expect.element(screen.getByText(PLACEHOLDER)).not.toBeInTheDocument();
    await expect
      .element(screen.getByPlaceholder(PLACEHOLDER))
      .not.toBeInTheDocument();
  });

  it("asks for a longer query before searching", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("a");

    await expect
      .element(screen.getByText("Type at least 2 characters to search"))
      .toBeVisible();
  });

  it("finds a company by name", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("Boulangerie");

    await expect
      .element(
        screen
          .getByRole("group", { name: "Companies" })
          .getByText("Boulangerie Martin"),
      )
      .toBeVisible();
  });

  it("matches words by their start, ignoring accents and case", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("BOULÂN mar");

    await expect
      .element(
        screen
          .getByRole("group", { name: "Companies" })
          .getByText(/Boulangerie Martin/),
      )
      .toBeVisible();
  });

  it("does not match a term found inside a word", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("langerie");

    await expect.element(screen.getByText("No result found")).toBeVisible();
  });

  it("finds a note by its text, which no page-specific search can do", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("sourdough");

    await expect.element(screen.getByText("Contact notes")).toBeVisible();
    await expect
      .element(screen.getByText("Called about the sourdough contract"))
      .toBeVisible();
  });

  it("shows the note's contact as the result subtitle", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("sourdough");

    await expect
      .element(
        screen
          .getByRole("group", { name: "Contact notes" })
          .getByText("Ada Lovelace"),
      )
      .toBeVisible();
  });

  it("searches a record's own fields only, like the database", async () => {
    const screen = await render(<Dialog />);

    // the company matches, but its contact Ada Lovelace does not: her
    // company's name is not one of her own fields
    await screen.getByPlaceholder(PLACEHOLDER).fill("Boulangerie");
    await expect
      .element(
        screen
          .getByRole("group", { name: "Companies" })
          .getByText(/Boulangerie Martin/),
      )
      .toBeVisible();
    await expect
      .element(screen.getByRole("group", { name: "Contacts" }))
      .not.toBeInTheDocument();
  });

  it("keeps subtitles for records on id 0, which FakeRest generators use", async () => {
    const screen = await render(<Dialog data={zeroIdData} />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("sourdough");

    // the title is the note's text, cut to show the matched word
    await expect
      .element(screen.getByText(/zeroth contact about sourdough/))
      .toBeVisible();
    await expect
      .element(
        screen
          .getByRole("group", { name: "Contact notes" })
          .getByText("Ada Lovelace"),
      )
      .toBeVisible();
    await expect
      .element(
        screen.getByRole("group", { name: "Deals" }).getByText("Zero Corp"),
      )
      .toBeVisible();
  });

  it("shows the deal's company as its subtitle", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("sourdough");

    await expect
      .element(
        screen
          .getByRole("group", { name: "Deals" })
          .getByText("Boulangerie Martin"),
      )
      .toBeVisible();
  });

  it("hides archived deals and completed tasks", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("sourdough");

    await expect.element(screen.getByText("Live sourdough deal")).toBeVisible();
    await expect
      .element(screen.getByText("Archived sourdough deal"))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByText("Finished sourdough task"))
      .not.toBeInTheDocument();
  });

  it("shows and highlights where a record matched when its title does not", async () => {
    const screen = await render(<Dialog />);

    // "supply" is only in the deal's description, not in its name
    await screen.getByPlaceholder(PLACEHOLDER).fill("supply");

    const match = screen
      .getByRole("group", { name: "Deals" })
      .getByText("supply", { exact: true });
    await expect.element(match).toBeVisible();
    expect(match.element().tagName).toBe("MARK");
  });

  it("highlights the query in result titles", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("boul");

    const match = screen
      .getByRole("group", { name: "Companies" })
      .getByText("Boul", { exact: true });
    await expect.element(match).toBeVisible();
    expect(match.element().tagName).toBe("MARK");
  });

  it("keeps search results out of the query cache the mobile app saves for offline use", async () => {
    await page.viewport(375, 667);
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("Boulangerie");
    await expect
      .element(screen.getByRole("group", { name: "Companies" }))
      .toBeVisible();
    const searchedAt = Date.now();
    // any later cache change saves a snapshot that includes the results
    await screen.getByPlaceholder(PLACEHOLDER).fill("B");

    const readSavedCache = () =>
      JSON.parse(localStorage.getItem("REACT_QUERY_OFFLINE_CACHE") ?? "null");
    await expect
      .poll(() => readSavedCache()?.timestamp ?? 0, { timeout: 3000 })
      .toBeGreaterThan(searchedAt);
    expect(JSON.stringify(readSavedCache())).not.toContain("globalSearch");
  });

  it("reports a failed search instead of loading forever while offline", async () => {
    const screen = await render(
      <Dialog
        dataProvider={{
          globalSearch: async () => {
            throw new Error("Failed to fetch");
          },
        }}
      />,
    );
    const input = screen.getByPlaceholder(PLACEHOLDER);
    await expect.element(input).toBeVisible();

    onlineManager.setOnline(false);
    try {
      await input.fill("Boulangerie");

      // react-query retries 3 times with a backoff before giving up
      await expect
        .element(screen.getByRole("alert"), { timeout: 10_000 })
        .toBeVisible();
    } finally {
      onlineManager.setOnline(true);
    }
  }, 15_000);

  it("reports when nothing matches", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("zzzzznomatch");

    await expect.element(screen.getByText("No result found")).toBeVisible();
  });

  it("forgets a term typed just before closing", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("Boulangerie");
    // closes before the search debounce elapses (this Dialog stays open, as
    // its open prop does not follow the close request)
    await userEvent.keyboard("{Escape}");
    await new Promise((resolve) => setTimeout(resolve, 500));

    await expect.element(screen.getByPlaceholder(PLACEHOLDER)).toHaveValue("");
    await expect
      .element(screen.getByText("Type at least 2 characters to search"))
      .toBeVisible();
  });
});

describe("GlobalSearchDialog with many results in a group", () => {
  const manyCompanies = {
    ...data,
    companies: Array.from({ length: 5 }, (_, index) => ({
      id: index + 1,
      name: `Bakery ${index + 1}`,
      sector: "Food",
      created_at: `2025-01-0${index + 1}T10:00:00.000Z`,
    })),
    contact_notes: [
      {
        contact_id: 1,
        date: "2025-02-01T10:00:00.000Z",
        id: 1,
        sales_id: 0,
        status: "warm",
        text: "Visited the bakery",
      },
    ],
  };

  beforeEach(async () => {
    await page.viewport(1600, 900);
  });

  it("shows the first results of each group and a link to the rest", async () => {
    const screen = await render(<Dialog data={manyCompanies} />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("bakery");

    const companies = screen.getByRole("group", { name: "Companies" });
    await expect.element(companies.getByText("Show more")).toBeVisible();
    expect(companies.getByRole("option").elements()).toHaveLength(4);
    await expect
      .element(
        screen
          .getByRole("group", { name: "Contact notes" })
          .getByText("Visited the bakery"),
      )
      .toBeVisible();
  });

  it("shows the rest of a group when asked", async () => {
    const screen = await render(<Dialog data={manyCompanies} />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("bakery");
    const companies = screen.getByRole("group", { name: "Companies" });
    await companies.getByText("Show more").click();

    await expect.element(companies.getByText("Bakery 1")).toBeVisible();
    expect(companies.getByRole("option").elements()).toHaveLength(5);
  });
});

const messaging = {
  mails: [
    {
      id: "m-1",
      subject: "Sourdough quote",
      from: { name: "Zoe Martin", email: "zoe@example.test" },
      receivedAt: "2026-11-20T10:00:00Z",
    },
  ],
  events: [
    {
      id: "e-1",
      title: "Sourdough tasting",
      place: "Chez Marcel",
      start: "2026-12-02T12:00:00",
    },
  ],
  unavailable: [],
};

describe("GlobalSearchDialog with mails and events", () => {
  const withMessaging = (searchMessaging: () => Promise<unknown>) => (
    <StoryWrapper data={data} dataProvider={{ searchMessaging } as any}>
      <GlobalSearchDialog open onOpenChange={() => {}} />
    </StoryWrapper>
  );

  beforeEach(async () => {
    await page.viewport(1600, 900);
  });

  it("lists mails and events after the records, in their own groups", async () => {
    const screen = await render(withMessaging(async () => messaging));

    await screen.getByPlaceholder(PLACEHOLDER).fill("sourdough");

    await expect
      .element(
        screen.getByRole("group", { name: "Mails" }).getByText("Zoe Martin"),
      )
      .toBeVisible();
    await expect
      .element(
        screen.getByRole("group", { name: "Events" }).getByText("Chez Marcel"),
      )
      .toBeVisible();
    const headings = [...document.querySelectorAll("[cmdk-group-heading]")].map(
      (el) => el.textContent,
    );
    expect(headings.slice(-3)).toEqual(["Contact notes", "Mails", "Events"]);
  });

  it("opens the message in Messagerie when a mail is chosen", async () => {
    const screen = await render(withMessaging(async () => messaging));

    await screen.getByPlaceholder(PLACEHOLDER).fill("sourdough");
    await screen.getByRole("option", { name: /Sourdough quote/ }).click();

    await expect
      .element(screen.getByRole("heading", { level: 1, name: /mail/i }))
      .toBeInTheDocument();
    await expect
      .element(screen.getByPlaceholder(PLACEHOLDER))
      .not.toBeInTheDocument();
  });

  it("opens the Agenda on the day of the event when an event is chosen", async () => {
    const screen = await render(withMessaging(async () => messaging));

    await screen.getByPlaceholder(PLACEHOLDER).fill("sourdough");
    await screen.getByRole("option", { name: /Sourdough tasting/ }).click();

    await expect
      .element(screen.getByRole("heading", { level: 1, name: "Calendar" }))
      .toBeInTheDocument();
    await expect
      .element(screen.getByRole("heading", { name: /December 2, 2026/ }))
      .toBeInTheDocument();
  });

  it("still shows the records when mails and events cannot be searched", async () => {
    const screen = await render(
      withMessaging(async () => {
        throw new Error("Failed to fetch");
      }),
    );

    await screen.getByPlaceholder(PLACEHOLDER).fill("Boulangerie");

    await expect
      .element(
        screen
          .getByRole("group", { name: "Companies" })
          .getByText("Boulangerie Martin"),
      )
      .toBeVisible();
  });
});

describe("GlobalSearchDialog on mobile", () => {
  beforeEach(async () => {
    await page.viewport(375, 667);
  });

  it("omits deals, which have no page on the mobile layout", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("sourdough");

    // The note matches too, so a visible result proves the query ran.
    await expect
      .element(screen.getByText("Called about the sourdough contract"))
      .toBeVisible();
    await expect
      .element(screen.getByText("Live sourdough deal"))
      .not.toBeInTheDocument();
  });

  it("still finds tasks, which link to their contact", async () => {
    const screen = await render(<Dialog />);

    await screen.getByPlaceholder(PLACEHOLDER).fill("sourdough");

    await expect
      .element(
        screen
          .getByRole("group", { name: "Tasks" })
          .getByText("Chase the sourdough quote"),
      )
      .toBeVisible();
  });
});

describe("GlobalSearchDialog recent records", () => {
  const RECENT_GROUP = { name: "Recent" };

  beforeEach(async () => {
    await page.viewport(1600, 900);
  });

  it("shows the search hint before anything was opened", async () => {
    const screen = await render(<Dialog />);

    await expect
      .element(screen.getByText("Type at least 2 characters to search"))
      .toBeVisible();
    await expect
      .element(screen.getByRole("group", RECENT_GROUP))
      .not.toBeInTheDocument();
  });

  // The palette lives in the layout, as in the app: it survives the navigation
  // a chosen result triggers, so the recent records are read on the next open.
  const renderInLayout = () =>
    render(
      <StoryWrapper data={data} layoutChildren={<GlobalSearchButton />}>
        <div />
      </StoryWrapper>,
    );

  const openPalette = async (
    screen: Awaited<ReturnType<typeof renderInLayout>>,
  ) => screen.getByRole("button", { name: "Search", exact: true }).click();

  it("lists the records opened from the search, latest first", async () => {
    const screen = await renderInLayout();

    await openPalette(screen);
    await screen.getByPlaceholder(PLACEHOLDER).fill("Boulangerie");
    await screen.getByRole("option", { name: /Boulangerie Martin/ }).click();
    await openPalette(screen);
    await screen.getByPlaceholder(PLACEHOLDER).fill("Ada");
    await screen.getByRole("option", { name: /Ada Lovelace/ }).click();
    await openPalette(screen);

    const group = screen.getByRole("group", RECENT_GROUP);
    await expect.element(group.getByText("Ada Lovelace")).toBeVisible();
    expect(
      group
        .getByRole("option")
        .elements()
        .map((option) => option.textContent),
    ).toEqual([
      expect.stringContaining("Ada Lovelace"),
      expect.stringContaining("Boulangerie Martin"),
    ]);
  });

  it("replaces them with search results once the user types", async () => {
    const screen = await renderInLayout();

    await openPalette(screen);
    await screen.getByPlaceholder(PLACEHOLDER).fill("Boulangerie");
    await screen.getByRole("option", { name: /Boulangerie Martin/ }).click();
    await openPalette(screen);
    await expect.element(screen.getByRole("group", RECENT_GROUP)).toBeVisible();

    await screen.getByPlaceholder(PLACEHOLDER).fill("Ada");

    await expect
      .element(screen.getByRole("group", { name: "Contacts" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("group", RECENT_GROUP))
      .not.toBeInTheDocument();
  });

  it("does not fetch records before the user types", async () => {
    const globalSearch = vi.fn();
    await render(<Dialog dataProvider={{ globalSearch }} />);

    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(globalSearch).not.toHaveBeenCalled();
  });
});

describe("GlobalSearchButton: keyboard and focus", () => {
  beforeEach(async () => {
    await page.viewport(1600, 900);
  });

  it("names the palette field and gives the focus back to the button on Escape", async () => {
    await render(
      <StoryWrapper data={data}>
        <GlobalSearchButton />
      </StoryWrapper>,
    );
    const opener = page.getByRole("button", { name: "Search", exact: true });
    await opener.click();
    await expect
      .element(page.getByRole("combobox", { name: "Search", exact: true }))
      .toBeVisible();

    await userEvent.keyboard("{Escape}");

    await expect
      .element(page.getByPlaceholder(PLACEHOLDER))
      .not.toBeInTheDocument();
    await expect.poll(() => document.activeElement).toBe(opener.element());
  });

  it("opens on Ctrl+K and Cmd+K", async () => {
    await render(
      <StoryWrapper data={data}>
        <GlobalSearchButton />
      </StoryWrapper>,
    );

    await userEvent.keyboard("{Control>}k{/Control}");
    await expect.element(page.getByPlaceholder(PLACEHOLDER)).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByPlaceholder(PLACEHOLDER))
      .not.toBeInTheDocument();

    await userEvent.keyboard("{Meta>}k{/Meta}");
    await expect.element(page.getByPlaceholder(PLACEHOLDER)).toBeVisible();
  });

  it("opens on / outside a text field", async () => {
    await render(
      <StoryWrapper data={data}>
        <GlobalSearchButton />
      </StoryWrapper>,
    );

    await userEvent.keyboard("/");

    await expect.element(page.getByPlaceholder(PLACEHOLDER)).toBeVisible();
  });

  it("types / in a field instead of opening the palette", async () => {
    const screen = await render(
      <StoryWrapper data={data}>
        <GlobalSearchButton />
        <input aria-label="probe" />
      </StoryWrapper>,
    );
    const field = screen.getByRole("textbox", { name: "probe" });
    await field.click();

    await userEvent.keyboard("/");

    await expect.element(field).toHaveValue("/");
    await expect
      .element(page.getByPlaceholder(PLACEHOLDER))
      .not.toBeInTheDocument();
  });

  it("lets an IME composition keep the / key, without opening the palette", async () => {
    await render(
      <StoryWrapper data={data}>
        <GlobalSearchButton />
      </StoryWrapper>,
    );
    const slashKeydown = (isComposing: boolean) =>
      new KeyboardEvent("keydown", {
        key: "/",
        isComposing,
        bubbles: true,
        cancelable: true,
      });

    // Control: a real plain slash opens the palette, so the listener is live.
    await userEvent.keyboard("/");
    await expect.element(page.getByPlaceholder(PLACEHOLDER)).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByPlaceholder(PLACEHOLDER))
      .not.toBeInTheDocument();

    // Under IME composition the same key must neither open nor be consumed.
    const composingSlash = slashKeydown(true);
    (document.activeElement ?? document.body).dispatchEvent(composingSlash);

    expect(composingSlash.defaultPrevented).toBe(false);
    await expect
      .element(page.getByPlaceholder(PLACEHOLDER))
      .not.toBeInTheDocument();
  });

  it("shows the shortcut in the search button tooltip", async () => {
    await render(
      <StoryWrapper data={data}>
        <GlobalSearchButton />
      </StoryWrapper>,
    );
    const opener = page.getByRole("button", { name: "Search", exact: true });
    await expect
      .element(opener)
      .toHaveAttribute("aria-keyshortcuts", "Control+K Meta+K");

    await opener.hover();

    await expect.element(page.getByText("Search (Ctrl+K or ⌘K)")).toBeVisible();
  });
});

describe("GlobalSearchButton creation actions", () => {
  const LocationProbe = () => {
    const location = useLocation();
    return (
      <div data-testid="location">{`${location.pathname}${location.search}`}</div>
    );
  };

  beforeEach(async () => {
    await page.viewport(1600, 900);
  });

  it.each([
    ["New contact", "/contacts/create"],
    ["New deal", "/deals/create"],
    ["Write an email", "/mail?compose=new"],
  ])("opens %s on its create route", async (label, path) => {
    const screen = await render(
      <StoryWrapper data={data} layoutChildren={<LocationProbe />}>
        <GlobalSearchButton />
      </StoryWrapper>,
    );

    await page.getByRole("button", { name: "Search", exact: true }).click();
    await screen.getByRole("option", { name: label }).click();

    await expect
      .element(screen.getByTestId("location"))
      .toHaveTextContent(path);
  });

  it("runs the highlighted action with the arrow keys and Enter", async () => {
    const ROUTES: Record<string, string> = {
      "New contact": "/contacts/create",
      "New deal": "/deals/create",
      "Write an email": "/mail?compose=new",
    };
    const screen = await render(
      <StoryWrapper data={data} layoutChildren={<LocationProbe />}>
        <GlobalSearchButton />
      </StoryWrapper>,
    );
    await userEvent.keyboard("{Control>}k{/Control}");
    await expect.element(page.getByPlaceholder(PLACEHOLDER)).toBeVisible();
    const highlighted = () =>
      document
        .querySelector<HTMLElement>('[cmdk-item][data-selected="true"]')
        ?.textContent?.trim();
    const before = highlighted();

    await userEvent.keyboard("{ArrowDown}");
    const after = highlighted();
    expect(after).toBeTruthy();
    expect(after).not.toBe(before);

    await userEvent.keyboard("{Enter}");

    const route = ROUTES[after!];
    if (route) {
      await expect
        .element(screen.getByTestId("location"))
        .toHaveTextContent(route);
    } else {
      await expect
        .element(screen.getByText("Create task", { exact: true }))
        .toBeVisible();
    }
  });

  it("opens the task create sheet", async () => {
    const screen = await render(
      <StoryWrapper data={data} layoutChildren={<LocationProbe />}>
        <GlobalSearchButton />
      </StoryWrapper>,
    );

    await page.getByRole("button", { name: "Search", exact: true }).click();
    await screen.getByRole("option", { name: "New task" }).click();

    await expect
      .element(screen.getByText("Create task", { exact: true }))
      .toBeVisible();
    await expect.element(screen.getByTestId("location")).toHaveTextContent("/");
  });
});

describe("GlobalSearchDialog: long result titles", () => {
  it("cuts a very long name inside the dialog instead of overflowing it", async () => {
    await page.viewport(1440, 900);
    const longName =
      "Boulangerie Dupont & Fils avec un nom d'entreprise extraordinairement long pour la recherche";
    await render(
      <Dialog
        data={{
          ...data,
          companies: [{ id: 9, name: longName, sector: "Food" }],
          contacts: [],
          contact_notes: [],
          deals: [],
          tasks: [],
        }}
      />,
    );
    await userEvent.type(page.getByPlaceholder(PLACEHOLDER), "boulangerie");
    const option = page.getByRole("option", { name: /Boulangerie Dupont/ });
    await expect.element(option).toBeVisible();
    const dialog = document.querySelector<HTMLElement>(
      "[data-slot=dialog-content]",
    )!;
    const item = option.element() as HTMLElement;
    expect(item.scrollWidth).toBeLessThanOrEqual(item.clientWidth);
    expect(item.getBoundingClientRect().right).toBeLessThanOrEqual(
      dialog.getBoundingClientRect().right,
    );
  });
});
