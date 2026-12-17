import {
  ResourceContextProvider,
  ShowBase,
  useDataProvider,
  type DataProvider,
} from "ra-core";
import { useQueryClient } from "@tanstack/react-query";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { createDataProvider } from "@/components/atomic-crm/providers/fakerest";
import {
  buildCompany,
  buildContact,
  buildDeal,
  createCrmDb,
  StoryWrapper,
} from "@/test/StoryWrapper";
import { NoteCreateSheet } from "../notes/NoteCreateSheet";
import { TaskCreateSheet } from "../tasks/TaskCreateSheet";
import { ContactAside } from "../contacts/ContactAside";
import { ContactEditSheet } from "../contacts/ContactEditSheet";
import { HubPage } from "./HubPage";
import { MobileSuccess } from "./HubPage.mobile.stories";

const mockIsMobile = vi.hoisted(() => vi.fn(() => true));
vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: mockIsMobile,
}));
vi.mock("./timeline/timelineApi", async (importOriginal) => {
  const original = await importOriginal<object>();
  return {
    ...original,
    timelineApi: {
      getPage: async () => ({ items: [], nextCursor: null }),
    },
  };
});

describe("HubPage", () => {
  beforeEach(() => {
    mockIsMobile.mockReturnValue(true);
  });

  it("renders the tasks tab with no unresolved plural placeholder before nb_tasks is available", async () => {
    const screen = await render(<MobileSuccess />);

    await expect
      .element(screen.getByRole("tab", { name: "Tasks" }))
      .toBeVisible();
    await expect
      .poll(
        () => screen.container.textContent?.includes("%{smart_count}") ?? false,
      )
      .toBe(false);
    await expect
      .poll(() => screen.container.textContent?.includes("||||") ?? false)
      .toBe(false);
  });

  it("offers no refresh in the header of a contact page (search lives in the shell's top bar)", async () => {
    const screen = await render(<MobileSuccess />);

    await expect
      .element(screen.getByRole("button", { name: "Search", exact: true }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Refresh" }))
      .not.toBeInTheDocument();
  });

  it("goes back to the page named in ?from= and points the breadcrumb there", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          companies: [buildCompany({ id: 3, name: "Acme" })],
          contacts: [buildContact({ id: 1 })],
        }}
        initialEntries={["/contacts/1/show?from=/companies/3/show"]}
      >
        <HubPage resource="contacts" id={1} />
      </StoryWrapper>,
    );

    await expect
      .element(
        screen
          .getByRole("navigation", { name: /breadcrumb/i })
          .getByRole("link", { name: "Contacts" }),
      )
      .toHaveAttribute("href", "/companies/3/show");
    await screen.getByRole("button", { name: "Go Back" }).click();

    await expect
      .element(screen.getByRole("heading", { level: 1, name: "Acme" }))
      .toBeVisible();
  });

  it("opens on the tab named in the URL, as global search links to tasks", async () => {
    const screen = await render(
      <StoryWrapper
        data={{ contacts: [buildContact({ id: 1 })] }}
        initialEntries={["/?tab=tasks"]}
      >
        <HubPage resource="contacts" id={1} />
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("tab", { name: "Tasks" }))
      .toHaveAttribute("aria-selected", "true");
  });

  it("shows the contact tasks tab after creating a task for the contact", async () => {
    const screen = await render(
      <StoryWrapper data={{ contacts: [buildContact({ id: 1 })] }}>
        <TaskCreateSheet open onOpenChange={() => {}} contact_id={1} />
      </StoryWrapper>,
    );

    await screen.getByLabelText(/description/i).fill("Call back");
    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect
      .element(screen.getByRole("tab", { name: "Tasks" }))
      .toHaveAttribute("aria-selected", "true");
    await expect.element(screen.getByText("Call back")).toBeVisible();
  });

  it("saves a contact edit right away, without a success snackbar", async () => {
    let dataProvider: DataProvider | null = null;
    const DataProviderListener = () => {
      dataProvider = useDataProvider();
      return null;
    };

    const screen = await render(
      <StoryWrapper
        data={{ contacts: [buildContact({ id: 1, first_name: "Ada" })] }}
      >
        <DataProviderListener />
        <ContactEditSheet open onOpenChange={() => {}} contactId={1} />
      </StoryWrapper>,
    );

    // The form renders before the record loads, then resets to it: typing
    // earlier gets overwritten.
    await expect
      .element(screen.getByLabelText(/first name/i))
      .toHaveValue("Ada");
    await screen.getByLabelText(/first name/i).fill("Grace");
    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect
      .poll(async () => {
        const { data } = await dataProvider!.getOne("contacts", { id: 1 });
        return data.first_name;
      })
      .toBe("Grace");
    expect(screen.getByText("Element updated").query()).toBeNull();
    expect(screen.getByRole("button", { name: /undo/i }).query()).toBeNull();
  });

  it("shows the new note after creating it", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          contacts: [
            buildContact({ id: 1, first_name: "Ada", last_name: "Lovelace" }),
          ],
        }}
      >
        <NoteCreateSheet open onOpenChange={() => {}} contact_id={1} />
      </StoryWrapper>,
    );

    await screen.getByRole("textbox").first().fill("Met at the fair");
    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect
      .element(screen.getByRole("heading", { name: "Note for Ada Lovelace" }))
      .toBeVisible();
    await expect.element(screen.getByText("Met at the fair")).toBeVisible();
    expect(screen.getByRole("tab", { name: "Notes" }).query()).toBeNull();
  });

  it("stays on the note after editing it", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          contacts: [
            buildContact({ id: 1, first_name: "Ada", last_name: "Lovelace" }),
          ],
          contact_notes: [
            {
              id: 1,
              contact_id: 1,
              text: "Met at the fair",
              date: "2025-01-01T10:00:00.000Z",
              sales_id: 0,
              status: "warm",
              attachments: [],
            },
          ],
        }}
        initialEntries={["/contacts/1/notes/1"]}
      >
        {null}
      </StoryWrapper>,
    );

    await screen.getByRole("button", { name: "Edit note" }).click();
    await screen.getByRole("textbox").first().fill("Met at the conference");
    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect
      .element(screen.getByText("Met at the conference"))
      .toBeVisible();
    await expect
      .element(screen.getByRole("heading", { name: "Note for Ada Lovelace" }))
      .toBeVisible();
    expect(screen.getByRole("tab", { name: "Notes" }).query()).toBeNull();
  });

  it.each([
    [0, false],
    [1, true],
  ])(
    "newsletter flag %s: label shown is %s, with no stray zero",
    async (flag, shown) => {
      const screen = await render(
        <StoryWrapper
          data={{
            contacts: [
              buildContact({
                id: 1,
                first_name: "Nora",
                last_name: "Newsman",
                has_newsletter: flag as any,
              }),
            ],
          }}
          initialEntries={["/?tab=details"]}
        >
          <HubPage resource="contacts" id={1} />
        </StoryWrapper>,
      );

      await expect
        .element(screen.getByText("Nora Newsman").first())
        .toBeVisible();
      const label = screen.getByText("Has newsletter");
      if (shown) await expect.element(label).toBeVisible();
      else await expect.element(label).not.toBeInTheDocument();
      const hasStrayZero = Array.from(
        screen.container.querySelectorAll("*"),
      ).some((el) =>
        Array.from(el.childNodes).some(
          (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim() === "0",
        ),
      );
      expect(hasStrayZero).toBe(false);
    },
  );

  it("links phone numbers to the dialer, keeping the extension as a pause", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          contacts: [
            buildContact({
              id: 1,
              phone_jsonb: [{ number: "(263) 963-6427 x6649", type: "Work" }],
            }),
          ],
        }}
        initialEntries={["/?tab=details"]}
      >
        <HubPage resource="contacts" id={1} />
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("link", { name: "(263) 963-6427 x6649" }))
      .toHaveAttribute("href", "tel:2639636427,6649");
  });

  it("shows an error when the contact cannot be loaded", async () => {
    const screen = await render(
      <StoryWrapper data={{ contacts: [] }}>
        {/* An id no other test loads, so no persisted query cache can serve it */}
        <HubPage resource="contacts" id={404} />
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByText("Error loading contact"))
      .toBeVisible();
  });

  it("keeps showing a loaded contact when refreshing it fails", async () => {
    const contact = buildContact({ id: 405 });
    const baseDataProvider = createDataProvider({
      db: createCrmDb({ contacts: [contact] }),
      silent: true,
    });
    let isOffline = false;
    let refetchQueries: (() => Promise<void>) | null = null;

    const QueryClientListener = () => {
      const queryClient = useQueryClient();
      refetchQueries = () => queryClient.refetchQueries();
      return null;
    };

    const screen = await render(
      <StoryWrapper
        data={{ contacts: [contact] }}
        dataProvider={{
          getOne: (resource, params) =>
            isOffline && resource === "contacts"
              ? Promise.reject(new Error("Failed to fetch"))
              : baseDataProvider.getOne(resource, params),
        }}
      >
        <QueryClientListener />
        <HubPage resource="contacts" id={contact.id} />
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByRole("tab", { name: "Tasks" }))
      .toBeVisible();

    isOffline = true;
    await refetchQueries!();

    await expect
      .element(screen.getByText("Error loading contact"))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("tab", { name: "Tasks" }))
      .toBeVisible();
  });

  it("names the status list of the aside after its section (A06)", async () => {
    mockIsMobile.mockReturnValue(false);
    const contact = buildContact({ status: "warm" });

    const screen = await render(
      <StoryWrapper data={{ contacts: [contact] }}>
        <ResourceContextProvider value="contacts">
          <ShowBase id={contact.id}>
            <ContactAside />
          </ShowBase>
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("combobox", { name: "Status" }))
      .toHaveTextContent("Warm");
  });

  it("shows no date line for a contact that has no date, never 1 January 1970", async () => {
    mockIsMobile.mockReturnValue(false);
    const contact = buildContact({
      first_seen: null,
      last_seen: null,
    } as never);

    const screen = await render(
      <StoryWrapper data={{ contacts: [contact] }}>
        <ResourceContextProvider value="contacts">
          <ShowBase id={contact.id}>
            <ContactAside />
          </ShowBase>
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("combobox", { name: "Status" }))
      .toBeVisible();
    expect(screen.container.textContent).not.toMatch(/1970|Added on/);
  });

  it("updates the contact status from the aside", async () => {
    mockIsMobile.mockReturnValue(false);

    let dataProvider: DataProvider | null = null;
    const contact = buildContact({ status: "warm" });

    const DataProviderListener = () => {
      dataProvider = useDataProvider();
      return null;
    };

    const screen = await render(
      <StoryWrapper data={{ contacts: [contact] }}>
        <DataProviderListener />
        <ResourceContextProvider value="contacts">
          <ShowBase id={contact.id}>
            <ContactAside />
          </ShowBase>
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("combobox"))
      .toHaveTextContent("Warm");

    await screen.getByRole("combobox").click();
    await screen.getByRole("option", { name: /hot/i }).click();

    await expect
      .poll(async () => {
        const { data } = await dataProvider!.getOne("contacts", {
          id: contact.id,
        });
        return data.status;
      })
      .toBe("hot");

    await expect.element(screen.getByRole("combobox")).toHaveTextContent("Hot");
  });

  describe("on a phone, 44 px targets and the desktop actions (D02, D05, D06)", () => {
    beforeEach(async () => {
      // The 44 px targets come from CSS under 768 px, not from the mocked hook.
      await page.viewport(390, 844);
    });
    afterEach(async () => {
      await page.viewport(1280, 800);
    });
    const height = (element: Element) => element.getBoundingClientRect().height;
    const width = (element: Element) => element.getBoundingClientRect().width;
    const Phone = () => (
      <StoryWrapper
        data={{
          companies: [buildCompany({ id: 7, name: "Acme" })],
          contacts: [
            buildContact({
              id: 1,
              first_name: "Ada",
              last_name: "Lovelace",
              company_id: 7,
            }),
          ],
        }}
      >
        <HubPage resource="contacts" id={1} />
      </StoryWrapper>
    );

    it("titles the page with the name only and offers the edit action like the desktop", async () => {
      const screen = await render(<Phone />);

      await expect
        .element(
          screen.getByRole("heading", { level: 1, name: "Ada Lovelace" }),
        )
        .toBeVisible();
      const visibleNames = Array.from(
        screen.container.querySelectorAll("*"),
      ).filter(
        (el) =>
          el.children.length === 0 &&
          el.textContent === "Ada Lovelace" &&
          el.getClientRects().length > 0 &&
          getComputedStyle(el).visibility !== "hidden" &&
          !el.closest(".sr-only") &&
          !el.closest("nav"),
      );
      expect(visibleNames).toHaveLength(1);
      expect(visibleNames[0].closest("h1")).not.toBeNull();
      await screen.getByRole("button", { name: "More actions" }).click();
      await expect
        .element(screen.getByRole("menuitem", { name: "Edit" }))
        .toBeVisible();
    });

    it("makes the company link at least 44 px and draws no second company logo", async () => {
      const screen = await render(<Phone />);

      const link = screen.getByRole("link", { name: "Acme" });
      await expect.element(link).toBeVisible();
      expect(height(link.element())).toBeGreaterThanOrEqual(44);
      expect(
        screen.container.querySelector(
          'a[href="/companies/7/show"][aria-hidden="true"]',
        ),
      ).toBeNull();
    });

    it("offers export, merge and delete in the overflow, as the desktop does", async () => {
      const screen = await render(<Phone />);

      await screen.getByRole("button", { name: "More actions" }).click();

      for (const name of ["Export vCard", "Merge", "Delete"]) {
        const item = screen.getByRole("menuitem", { name });
        await expect.element(item).toBeVisible();
        expect(height(item.element())).toBeGreaterThanOrEqual(44);
      }
    });

    it("gives every header action a 44 px target", async () => {
      const screen = await render(<Phone />);

      for (const name of [
        "Go Back",
        "Write",
        "Schedule",
        "New task",
        "Add note",
        "Call",
        "More actions",
      ]) {
        const target = screen.getByLabelText(name, { exact: true });
        await expect.element(target).toBeVisible();
        expect(height(target.element())).toBeGreaterThanOrEqual(44);
        expect(width(target.element())).toBeGreaterThanOrEqual(44);
      }
    });

    it("shows the tabs Thread, Deals, Tasks, Files and Info", async () => {
      const screen = await render(<Phone />);

      for (const name of ["Thread", "Deals", "Tasks", "Files", "Info"]) {
        await expect.element(screen.getByRole("tab", { name })).toBeVisible();
      }
      await expect
        .element(screen.getByRole("tab", { name: "Thread" }))
        .toHaveAttribute("aria-selected", "true");
    });
  });

  describe("the interim slots keep what the contact page showed", () => {
    const data = {
      contacts: [
        buildContact({
          id: 1,
          first_name: "Ada",
          last_name: "Lovelace",
          phone_jsonb: [{ number: "01 23 45 67 89", type: "Work" }],
        }),
      ],
      contact_notes: [
        {
          id: 1,
          contact_id: 1,
          text: "Met at the fair",
          date: "2025-01-01T10:00:00.000Z",
          sales_id: 0,
          status: "warm",
          attachments: [
            {
              src: "/files/contract.pdf",
              title: "contract.pdf",
              type: "application/pdf",
            },
          ],
        },
      ],
      tasks: [
        {
          id: 1,
          contact_id: 1,
          type: "call",
          text: "Send the quote",
          due_date: "2020-01-01T00:00:00.000Z",
          sales_id: 0,
        },
      ],
      deals: [buildDeal({ id: 1, name: "Big deal", contact_ids: [1] })],
    } as never;

    it.each([
      ["thread", "Met at the fair"],
      ["tasks", "Send the quote"],
      ["deals", "Big deal"],
      ["files", "contract.pdf"],
    ])(
      "fills the %s tab with the existing contact content",
      async (tab, text) => {
        mockIsMobile.mockReturnValue(true);
        const screen = await render(
          <StoryWrapper data={data} initialEntries={[`/?tab=${tab}`]}>
            <HubPage resource="contacts" id={1} />
          </StoryWrapper>,
        );

        await expect
          .element(screen.getByText(new RegExp(text)).first())
          .toBeVisible();
      },
    );

    it("shows an empty state in Deals and Files when the contact has none", async () => {
      mockIsMobile.mockReturnValue(true);
      const screen = await render(
        <StoryWrapper
          data={{ contacts: [buildContact({ id: 1 })] }}
          initialEntries={["/?tab=deals"]}
        >
          <HubPage resource="contacts" id={1} />
        </StoryWrapper>,
      );

      await expect
        .element(screen.getByText("No deals for this contact."))
        .toBeVisible();
      await screen.getByRole("tab", { name: "Files" }).click();
      await expect
        .element(screen.getByText("No files for this contact."))
        .toBeVisible();
    });

    it("keeps the other query parameters when a tab is picked", async () => {
      mockIsMobile.mockReturnValue(true);
      const screen = await render(
        <StoryWrapper data={data} initialEntries={["/?from=/deals"]}>
          <HubPage resource="contacts" id={1} />
        </StoryWrapper>,
      );

      await screen.getByRole("tab", { name: "Tasks" }).click();

      await expect
        .element(screen.getByText(/Send the quote/).first())
        .toBeVisible();
      expect(window.location.search).not.toContain("tab=");
    });

    it("lays out the thread and a 320 px side zone behind a 1 px edge on a desktop", async () => {
      mockIsMobile.mockReturnValue(false);
      const screen = await render(
        <StoryWrapper data={data}>
          <HubPage resource="contacts" id={1} />
        </StoryWrapper>,
      );

      await expect
        .element(screen.getByText("Met at the fair").first())
        .toBeVisible();
      const side = screen.container.querySelector("aside") as HTMLElement;
      expect(side.getBoundingClientRect().width).toBe(320);
      expect(getComputedStyle(side).borderLeftWidth).toBe("1px");
      // Tasks, deals and files stay reachable in the side zone.
      await expect
        .element(screen.getByText(/Send the quote/).first())
        .toBeVisible();
      await expect.element(screen.getByText("Big deal")).toBeVisible();
      await expect
        .element(screen.getByText("contract.pdf").first())
        .toBeVisible();
      expect(screen.getByRole("tab").query()).toBeNull();
    });

    it("draws the shared header with a 40 px avatar and the five actions plus an overflow", async () => {
      mockIsMobile.mockReturnValue(false);
      const screen = await render(
        <StoryWrapper data={data}>
          <HubPage resource="contacts" id={1} />
        </StoryWrapper>,
      );

      await expect
        .element(
          screen.getByRole("heading", { level: 1, name: "Ada Lovelace" }),
        )
        .toBeVisible();
      const header = screen.container.querySelector(
        '[data-slot="hub-header"]',
      ) as HTMLElement;
      const avatar = header.querySelector(
        '[data-slot="avatar"]',
      ) as HTMLElement;
      expect(avatar.getBoundingClientRect().width).toBe(40);
      for (const name of [
        "Go Back",
        "Write",
        "Schedule",
        "New task",
        "Add note",
        "More actions",
      ]) {
        await expect
          .element(screen.getByLabelText(name, { exact: true }))
          .toBeVisible();
      }
      // A task row can carry a "Call" type icon too: the action is the link.
      const call = screen.getByRole("link", { name: "Call", exact: true });
      await expect.element(call).toBeVisible();
      await expect.element(call).toHaveAttribute("href", "tel:0123456789");
    });

    it("disables Call when the contact has no phone number", async () => {
      mockIsMobile.mockReturnValue(false);
      const screen = await render(
        <StoryWrapper data={{ contacts: [buildContact({ id: 1 })] }}>
          <HubPage resource="contacts" id={1} />
        </StoryWrapper>,
      );

      await expect
        .element(screen.getByLabelText("Call", { exact: true }))
        .toBeDisabled();
    });

    it("opens the task form from the header icon", async () => {
      mockIsMobile.mockReturnValue(false);
      const screen = await render(
        <StoryWrapper data={data}>
          <HubPage resource="contacts" id={1} />
        </StoryWrapper>,
      );

      await screen.getByLabelText("New task", { exact: true }).click();

      await expect.element(screen.getByLabelText(/description/i)).toBeVisible();
    });

    it("deletes with an Undo toast, no dialog, and Undo brings the contact back", async () => {
      mockIsMobile.mockReturnValue(false);
      let dataProvider: DataProvider | null = null;
      const Probe = () => {
        dataProvider = useDataProvider();
        return null;
      };
      const screen = await render(
        <StoryWrapper data={data}>
          <Probe />
          <HubPage resource="contacts" id={1} />
        </StoryWrapper>,
      );

      await screen.getByLabelText("More actions", { exact: true }).click();
      await screen.getByRole("menuitem", { name: "Delete" }).click();

      await expect
        .element(screen.getByText("Ada Lovelace deleted"))
        .toBeVisible();
      expect(
        screen.container.ownerDocument.querySelector('[role="dialog"]'),
      ).toBeNull();
      await expect
        .element(
          screen.getByRole("heading", { level: 1, name: "Ada Lovelace" }),
        )
        .not.toBeInTheDocument();

      await screen.getByRole("button", { name: "Undo" }).click();

      await expect
        .element(
          screen.getByRole("heading", { level: 1, name: "Ada Lovelace" }),
        )
        .toBeVisible();
      const { data: contact } = await dataProvider!.getOne("contacts", {
        id: 1,
      });
      expect(contact.first_name).toBe("Ada");
    });
  });
});
