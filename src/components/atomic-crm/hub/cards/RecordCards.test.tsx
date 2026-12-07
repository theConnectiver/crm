import { RecordContextProvider, useUpdate } from "ra-core";
import { render } from "vitest-browser-react";
import { buildContact, buildDeal, StoryWrapper } from "@/test/StoryWrapper";
import type { ReaderApi } from "../../mail/reader/readerApi";
import { Timeline } from "../timeline/Timeline";
import type { TimelineApi, TimelineItem } from "../timeline/timelineApi";

vi.mock("../../mail/mailbox-switch/useMailAccounts", () => ({
  useMailAccounts: () => ({
    accounts: [{ accountId: "acc1", email: "me@example.test" }],
    isPending: false,
  }),
  ownAccountId: () => "acc1",
}));

const contact = buildContact({
  id: 1,
  first_name: "Ada",
  last_name: "Lovelace",
});

const data = {
  contacts: [contact],
  tasks: [
    {
      id: 1,
      contact_id: 1,
      type: "call",
      text: "Send the quote",
      due_date: "2030-01-01T00:00:00.000Z",
      sales_id: 0,
    },
  ],
  contact_notes: [
    {
      id: 5,
      contact_id: 1,
      text: "Met at the fair",
      date: "2025-01-01T10:00:00.000Z",
      sales_id: 0,
      status: "warm",
    },
  ],
  deals: [
    buildDeal({ id: 1, name: "Acme deal", contact_ids: [1], stage: "won" }),
  ],
} as never;

/** Local time, `daysAgo` days back, at 14:02 (kept clear of midnight). */
const at = (daysAgo: number) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(14, 2, 0, 0);
  return d.getTime();
};

const mailItem = (id: string, ts: number): TimelineItem => ({
  id,
  kind: "mail",
  ts,
  threadId: "t1",
  direction: "in",
  mailboxRole: "inbox",
  subject: "Quote",
  hasAttachment: false,
  senderVerified: true,
});

const taskItem = (ts: number): TimelineItem => ({
  id: "1",
  kind: "task",
  ts,
  text: "Send the quote",
  type: "call",
  dueDate: "2030-01-01T00:00:00.000Z",
  doneDate: null,
  ownerEmail: "a@example.test",
});

const dealItem = (
  ts: number,
  change: "created" | "stage" = "stage",
  toStage = "won",
): TimelineItem => ({
  id: `a7-${change}`,
  kind: "deal",
  ts,
  dealId: 1,
  name: "Acme deal",
  change,
  fromStage: change === "stage" ? "opportunity" : null,
  toStage,
});

const noteItem = (ts: number): TimelineItem => ({
  id: "5",
  kind: "note",
  ts,
  text: "Met at the fair",
  status: "warm",
  ownerEmail: "a@example.test",
});

const linkItem = (ts: number): TimelineItem => ({
  id: "9",
  kind: "link",
  ts,
  accountId: "acc1",
  messageId: "m1",
  threadId: "t1",
  entityType: "task",
  entityId: 1,
});

const apiOf = (items: TimelineItem[]) =>
  ({
    async getPage() {
      return { items, nextCursor: null };
    },
  }) as unknown as TimelineApi;

const reader = {
  async getContent(_account: string, id: string) {
    return {
      id,
      threadId: "t1",
      subject: "",
      from: [],
      to: [],
      cc: [],
      replyTo: [],
      receivedAt: null,
      document: "",
      text: "",
      remoteImages: 0,
      imagesShown: false,
      attachments: [],
    };
  },
  async getThread() {
    throw new Error("unused");
  },
} as unknown as ReaderApi;

const renderTimeline = (items: TimelineItem[], dataProvider?: unknown) =>
  render(
    <StoryWrapper data={data} dataProvider={dataProvider as never}>
      <RecordContextProvider value={contact}>
        <Timeline api={apiOf(items)} reader={reader} />
      </RecordContextProvider>
    </StoryWrapper>,
  );

const namesOf = (container: Element) =>
  Array.from(
    container
      .querySelector('[role="log"]')!
      .querySelectorAll("article, section[aria-label]"),
  ).map((el) => el.getAttribute("aria-label") ?? "");

describe("the record cards of the hub timeline", () => {
  it("shows the task, stage change, note and link cards among the bubbles, oldest first", async () => {
    // Arrange: newest first, as the route returns them.
    const items = [
      mailItem("m2", at(0)),
      linkItem(at(1)),
      noteItem(at(2)),
      dealItem(at(3)),
      taskItem(at(4)),
      mailItem("m1", at(5)),
    ];

    // Act
    const screen = await renderTimeline(items);

    // Assert
    await expect.poll(() => namesOf(screen.container).length).toBe(6);
    const names = namesOf(screen.container);
    expect(names[0]).toMatch(/^Received from Ada, /);
    expect(names[1]).toBe("Task: Send the quote");
    expect(names[2]).toBe("Deal moved to stage “Won”, Acme deal");
    expect(names[3]).toMatch(/^Note, /);
    expect(names[4]).toBe("Task created from a mail");
    expect(names[5]).toMatch(/^Received from Ada, /);
  });

  it("checks a task in place, strikes it, and Undo reopens it", async () => {
    const screen = await renderTimeline([taskItem(at(1))]);

    const card = screen.getByRole("region", { name: "Task: Send the quote" });
    await card
      .getByRole("checkbox", { name: 'Mark "Send the quote" as done' })
      .click();

    await expect.element(screen.getByText("Task completed")).toBeVisible();
    await expect
      .element(
        card.getByRole("checkbox", {
          name: 'Mark "Send the quote" as to do',
        }),
      )
      .toBeVisible();
    expect(card.getByText("Send the quote").element().className).toContain(
      "line-through",
    );

    await screen.getByRole("button", { name: "Undo" }).click();
    await expect
      .element(
        card.getByRole("checkbox", { name: 'Mark "Send the quote" as done' }),
      )
      .toBeVisible();
    expect(card.getByText("Send the quote").element().className).not.toContain(
      "line-through",
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("opens the deal, the note and the mail from one icon each", async () => {
    const screen = await renderTimeline([
      linkItem(at(0)),
      noteItem(at(1)),
      dealItem(at(2)),
    ]);

    await expect
      .element(screen.getByRole("link", { name: "Open deal" }))
      .toHaveAttribute("href", "/deals/1/show");
    await expect
      .element(screen.getByRole("link", { name: "Open note" }))
      .toHaveAttribute("href", "/contacts/1/notes/5");
    await expect
      .element(screen.getByRole("link", { name: "Open the mail" }))
      .toHaveAttribute("href", "/mail?message=m1");
  });

  it("opens the task form from the pencil icon", async () => {
    const screen = await renderTimeline([taskItem(at(1))]);

    await screen.getByRole("button", { name: "Edit task" }).click();

    await expect.element(screen.getByRole("dialog")).toBeVisible();
  });

  it("words a deal creation as created, not as a stage change", async () => {
    const screen = await renderTimeline([
      dealItem(at(1), "created", "opportunity"),
    ]);

    await expect
      .element(
        screen.getByRole("region", {
          name: "Deal created in Opportunity, Acme deal",
        }),
      )
      .toBeVisible();
  });

  it("drops the card of a task that was deleted since the thread was loaded", async () => {
    // Arrange: the record read finds no task, whatever else is read.
    const dataProvider = {
      getMany: async (resource: string, params: { ids: unknown[] }) => ({
        data: resource === "tasks" ? [] : params.ids.map((id) => ({ id })),
      }),
    };

    // Act
    const screen = await renderTimeline(
      [taskItem(at(1)), mailItem("m1", at(2))],
      dataProvider,
    );

    // Assert
    await expect.poll(() => namesOf(screen.container).length).toBe(1);
    expect(namesOf(screen.container)[0]).toMatch(/^Received from Ada, /);
  });

  it("shows the new text of a note once it was edited through the data provider", async () => {
    // Arrange: a button standing for the note form saving an edit.
    const EditNote = () => {
      const [update] = useUpdate();
      return (
        <button
          type="button"
          onClick={() =>
            update("contact_notes", {
              id: 5,
              data: { text: "Met at the fair, wants a demo" },
              previousData: { id: 5 },
            })
          }
        >
          Save the note edit
        </button>
      );
    };
    const screen = await render(
      <StoryWrapper data={data}>
        <RecordContextProvider value={contact}>
          <Timeline api={apiOf([noteItem(at(1))])} reader={reader} />
          <EditNote />
        </RecordContextProvider>
      </StoryWrapper>,
    );
    await expect.element(screen.getByText("Met at the fair")).toBeVisible();

    // Act
    await screen.getByRole("button", { name: "Save the note edit" }).click();

    // Assert
    await expect
      .element(screen.getByText("Met at the fair, wants a demo"))
      .toBeVisible();
  });
});
