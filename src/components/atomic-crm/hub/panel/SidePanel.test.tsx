import { useDataProvider, type DataProvider } from "ra-core";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { buildContact, buildDeal, StoryWrapper } from "@/test/StoryWrapper";
import { HubPage } from "../HubPage";

const mockIsMobile = vi.hoisted(() => vi.fn(() => false));
vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: mockIsMobile,
}));

const data = {
  contacts: [
    buildContact({
      id: 1,
      first_name: "Ada",
      last_name: "Lovelace",
      phone_jsonb: [{ number: "01 23 45 67 89", type: "Work" }],
      email_jsonb: [{ email: "ada@example.com", type: "Work" }],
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
      due_date: "2030-01-01T00:00:00.000Z",
      sales_id: 0,
    },
    {
      id: 2,
      contact_id: 1,
      type: "call",
      text: "Sign the contract",
      due_date: "2020-01-01T00:00:00.000Z",
      done_date: "2020-01-02T00:00:00.000Z",
      sales_id: 0,
    },
  ],
  deals: [
    buildDeal({
      id: 1,
      name: "Big deal",
      contact_ids: [1],
      stage: "opportunity",
    }),
    buildDeal({ id: 2, name: "Old deal", contact_ids: [1], stage: "won" }),
  ],
} as never;

let dataProvider: DataProvider;
const Probe = () => {
  dataProvider = useDataProvider();
  return null;
};

const renderHub = (contactData: unknown = data, entries?: string[]) =>
  render(
    <StoryWrapper data={contactData as never} initialEntries={entries}>
      <Probe />
      <HubPage resource="contacts" id={1} />
    </StoryWrapper>,
  );

const noDialog = (container: Element) =>
  container.ownerDocument.querySelector('[role="dialog"]');

describe("the side panel of the hub", () => {
  beforeEach(async () => {
    mockIsMobile.mockReturnValue(false);
    await page.viewport(1440, 900);
  });
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it("lists Deals, Tasks, Notes, Files and Info, each with one add icon", async () => {
    const screen = await renderHub();

    await expect
      .element(screen.getByRole("complementary", { name: "Contact panel" }))
      .toBeVisible();
    const sectionsOf = () =>
      Array.from(
        screen.container.querySelectorAll(
          'aside[data-slot="side-panel"] section',
        ),
      ).filter((section) => section.querySelector("h2"));
    await expect.poll(() => sectionsOf().length).toBe(5);
    const sections = sectionsOf();
    expect(
      sections.map((section) => section.querySelector("h2")?.textContent),
    ).toEqual(["Deals", "Tasks", "Notes", "Files", "Info"]);
    // The heading row of each section carries exactly one add icon.
    for (const section of sections) {
      const heading = section.querySelector("h2")!.parentElement!;
      expect(heading.querySelectorAll('[data-action="add"]')).toHaveLength(1);
    }
  });

  it("shows one line in each empty section and keeps its add icon", async () => {
    const screen = await renderHub({ contacts: [buildContact({ id: 1 })] });

    for (const text of [
      "No deals for this contact.",
      "No tasks for this contact.",
      "No notes for this contact.",
      "No files for this contact.",
    ]) {
      await expect.element(screen.getByText(text)).toBeVisible();
    }
    for (const name of [
      "Add a deal",
      "Add a task",
      "Add a note",
      "Add a file",
    ]) {
      await expect
        .element(
          screen
            .getByRole("button", { name })
            .or(screen.getByRole("link", { name })),
        )
        .toBeVisible();
    }
  });

  it("lists only the open deals, with their stage", async () => {
    const screen = await renderHub();

    const deals = screen.getByRole("region", { name: "Deals" });
    await expect.element(deals.getByText("Big deal")).toBeVisible();
    await expect.element(deals.getByText("Opportunity")).toBeVisible();
    await expect.element(deals.getByText("Old deal")).not.toBeInTheDocument();
  });

  it("strikes a completed task lightly and keeps open tasks first", async () => {
    const screen = await renderHub();

    const tasks = screen.getByRole("region", { name: "Tasks" });
    await expect.element(tasks.getByText("Send the quote")).toBeVisible();
    const done = tasks.getByText("Sign the contract").element();
    expect(done.className).toContain("line-through");
    const open = tasks.getByText("Send the quote").element();
    expect(open.className).not.toContain("line-through");
    expect(
      open.compareDocumentPosition(done) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("checks a task in place and Undo reopens it", async () => {
    const screen = await renderHub();

    const tasks = screen.getByRole("region", { name: "Tasks" });
    await tasks
      .getByRole("checkbox", { name: 'Mark "Send the quote" as done' })
      .click();

    await expect.element(screen.getByText("Task completed")).toBeVisible();
    await expect
      .poll(async () => {
        const { data: task } = await dataProvider.getOne("tasks", { id: 1 });
        return task.done_date != null;
      })
      .toBe(true);
    await screen.getByRole("button", { name: "Undo" }).click();
    await expect
      .poll(async () => {
        const { data: task } = await dataProvider.getOne("tasks", { id: 1 });
        return task.done_date;
      })
      .toBeNull();
  });

  it("deletes a task with a named toast and Undo, and no dialog", async () => {
    const screen = await renderHub();

    const tasks = screen.getByRole("region", { name: "Tasks" });
    await tasks.getByRole("button", { name: "Delete task" }).first().click();

    await expect.element(screen.getByText("Task deleted")).toBeVisible();
    await expect
      .element(tasks.getByText("Send the quote"))
      .not.toBeInTheDocument();
    expect(noDialog(screen.container)).toBeNull();

    await screen.getByRole("button", { name: "Undo" }).click();
    await expect.element(tasks.getByText("Send the quote")).toBeVisible();
    const { data: task } = await dataProvider.getOne("tasks", { id: 1 });
    expect(task.text).toBe("Send the quote");
  });

  it("deletes a note with a named toast and Undo, and no dialog", async () => {
    const screen = await renderHub();

    const notes = screen.getByRole("region", { name: "Notes" });
    await expect.element(notes.getByText("Met at the fair")).toBeVisible();
    await notes.getByRole("button", { name: "Delete note" }).click();

    await expect.element(screen.getByText("Note deleted")).toBeVisible();
    await expect
      .element(notes.getByText("Met at the fair"))
      .not.toBeInTheDocument();
    expect(noDialog(screen.container)).toBeNull();

    await screen.getByRole("button", { name: "Undo" }).click();
    await expect.element(notes.getByText("Met at the fair")).toBeVisible();
    const { data: note } = await dataProvider.getOne("contact_notes", {
      id: 1,
    });
    expect(note.text).toBe("Met at the fair");
  });

  it("lists the files of the notes as links", async () => {
    const screen = await renderHub();

    const files = screen.getByRole("region", { name: "Files" });
    await expect
      .element(files.getByRole("link", { name: "contract.pdf" }))
      .toHaveAttribute("href", "/files/contract.pdf");
  });

  it("edits a phone number in place and saves it on Enter", async () => {
    const screen = await renderHub();

    const info = screen.getByRole("region", { name: "Info" });
    await info.getByRole("button", { name: "Edit phone number" }).click();
    const field = info.getByRole("textbox", { name: "Phone number" });
    await field.fill("07 00 00 00 01");
    await field
      .element()
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );

    await expect
      .poll(async () => {
        const { data: contact } = await dataProvider.getOne("contacts", {
          id: 1,
        });
        return contact.phone_jsonb[0].number;
      })
      .toBe("07 00 00 00 01");
    await expect
      .element(info.getByRole("link", { name: "07 00 00 00 01" }))
      .toHaveAttribute("href", "tel:0700000001");
  });

  it("keeps the old value when Escape cancels the edit", async () => {
    const screen = await renderHub();

    const info = screen.getByRole("region", { name: "Info" });
    await info.getByRole("button", { name: "Edit phone number" }).click();
    const field = info.getByRole("textbox", { name: "Phone number" });
    await field.fill("07 00 00 00 01");
    await field
      .element()
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );

    await expect
      .element(info.getByRole("link", { name: "01 23 45 67 89" }))
      .toBeVisible();
    const { data: contact } = await dataProvider.getOne("contacts", { id: 1 });
    expect(contact.phone_jsonb[0].number).toBe("01 23 45 67 89");
  });

  it("adds an address from the plus icon of Info", async () => {
    const screen = await renderHub();

    const info = screen.getByRole("region", { name: "Info" });
    await info
      .getByRole("button", { name: "Add a phone number or an e-mail address" })
      .click();
    const field = info.getByRole("textbox", {
      name: "Phone number or e-mail address",
    });
    await field.fill("ada@work.example");
    await field
      .element()
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );

    await expect
      .poll(async () => {
        const { data: contact } = await dataProvider.getOne("contacts", {
          id: 1,
        });
        return contact.email_jsonb.map(
          (entry: { email: string }) => entry.email,
        );
      })
      .toEqual(["ada@example.com", "ada@work.example"]);
  });

  it("collapses to one icon and opens again", async () => {
    const screen = await renderHub();

    await screen.getByRole("button", { name: "Hide panel" }).click();
    await expect
      .element(screen.getByRole("complementary", { name: "Contact panel" }))
      .not.toBeInTheDocument();

    await screen.getByRole("button", { name: "Show panel" }).click();
    await expect
      .element(screen.getByRole("complementary", { name: "Contact panel" }))
      .toBeVisible();
  });

  it("is a 320 px column behind a 1 px edge from 1280 px", async () => {
    const screen = await renderHub();

    const panel = screen.getByRole("complementary", { name: "Contact panel" });
    await expect.element(panel).toBeVisible();
    const side = panel.element() as HTMLElement;
    expect(side.getBoundingClientRect().width).toBe(320);
    expect(getComputedStyle(side).borderLeftWidth).toBe("1px");
  });

  it("opens the sections in a sheet under 1280 px, with no column", async () => {
    await page.viewport(1100, 800);
    const screen = await renderHub();

    await expect
      .element(screen.getByRole("complementary", { name: "Contact panel" }))
      .not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Show panel" }).click();

    const sheet = screen.getByRole("dialog", { name: "Contact panel" });
    await expect.element(sheet.getByText("Big deal")).toBeVisible();
    await expect.element(sheet.getByText("Send the quote")).toBeVisible();
  });

  it("fills the tabs with the sections on a phone, with no sheet", async () => {
    mockIsMobile.mockReturnValue(true);
    await page.viewport(390, 844);
    const screen = await renderHub(data, ["/?tab=tasks"]);

    const tasks = screen.getByRole("region", { name: "Tasks" });
    await expect.element(tasks.getByText("Send the quote")).toBeVisible();
    await expect
      .element(tasks.getByRole("button", { name: "Add a task" }))
      .toBeVisible();
    expect(
      screen.container.querySelector('aside[data-slot="side-panel"]'),
    ).toBeNull();
    expect(noDialog(screen.container)).toBeNull();

    await screen.getByRole("tab", { name: "Deals" }).click();
    await expect
      .element(
        screen.getByRole("region", { name: "Deals" }).getByText("Big deal"),
      )
      .toBeVisible();
  });

  it("shows each section as its own raised tile", async () => {
    const screen = await renderHub();
    const panel = screen.getByRole("complementary", { name: "Contact panel" });
    await expect.element(panel).toBeVisible();
    const query = () =>
      (panel.element() as HTMLElement).querySelectorAll(
        '[data-slot="panel-section"]',
      );
    await vi.waitFor(() => expect(query().length).toBeGreaterThanOrEqual(4));
    const tiles = query();
    for (const tile of tiles) {
      expect(getComputedStyle(tile).borderTopWidth).toBe("1px");
      expect(tile.querySelector('[data-slot="panel-section"]')).toBeNull();
    }
  });
});
