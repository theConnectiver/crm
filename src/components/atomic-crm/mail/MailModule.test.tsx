import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { HttpError } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import { MailModule } from "./MailModule";
import type { MailApi, MailMessage, Mailbox } from "./mailbox-switch/mailApi";

// A small stateful stand-in for the mail routes, so a click can be checked by
// what the user then sees. The routes themselves are tested against the real
// server in providers/http/mailMessages.node.test.ts.
const folder = (
  id: string,
  name: string,
  role: string | null,
  sortOrder = 1,
): Mailbox => ({
  id,
  name,
  parentId: null,
  role,
  sortOrder,
  totalEmails: 0,
  unreadEmails: 0,
  isSubscribed: true,
});

const message = (
  id: string,
  subject: string,
  box: string,
  extra: Partial<MailMessage> = {},
): MailMessage => ({
  id,
  threadId: null,
  mailboxIds: { [box]: true },
  keywords: {},
  from: [{ name: "Ada Lovelace", email: "ada@analytical.example" }],
  subject,
  preview: `Preview of ${subject}`,
  receivedAt: "2026-01-10T10:00:00Z",
  size: 100,
  hasAttachment: false,
  ...extra,
});

function fakeApi(initial: MailMessage[]) {
  let boxes: Mailbox[] = [
    folder("inbox", "Inbox", "inbox", 1),
    folder("clients", "Clients", null, 5),
    folder("trash", "Trash", "trash", 4),
  ];
  let messages = [...initial];
  let next = 1;
  const inBox = (id: string) => messages.filter((m) => m.mailboxIds[id]);
  const api: MailApi = {
    listAccounts: async () => [{ accountId: "acc", email: "me@example.test" }],
    listMailboxes: async () =>
      boxes.map((b) => ({
        ...b,
        totalEmails: inBox(b.id).length,
        unreadEmails: inBox(b.id).filter((m) => !m.keywords.$seen).length,
      })),
    listMessages: async (_acc, q = {}) => {
      const found = messages
        .filter((m) => !q.mailboxId || m.mailboxIds[q.mailboxId])
        .filter(
          (m) => !q.q || m.subject.toLowerCase().includes(q.q.toLowerCase()),
        );
      const position = q.position ?? 0;
      return {
        total: found.length,
        position,
        items: found.slice(position, position + (q.limit ?? 50)),
      };
    },
    act: async (_acc, { ids, action, mailboxId }) => {
      messages = messages.flatMap((m) => {
        if (!ids.includes(m.id)) return [m];
        if (action === "markRead")
          return [{ ...m, keywords: { ...m.keywords, $seen: true } }];
        if (action === "markUnread") return [{ ...m, keywords: {} }];
        if (action === "move")
          return [{ ...m, mailboxIds: { [mailboxId!]: true } }];
        if (action === "trash") return [{ ...m, mailboxIds: { trash: true } }];
        if (action === "destroy") return [];
        return [m];
      });
      return { updated: ids, failed: [] };
    },
    createFolder: async (_acc, { name }) => {
      const id = `f${next++}`;
      boxes = [...boxes, folder(id, name, null, 9)];
      return { id };
    },
    updateFolder: async (_acc, id, patch) => {
      boxes = boxes.map((b) => (b.id === id ? { ...b, ...patch } : b));
    },
    deleteFolder: async (_acc, id) => {
      if (inBox(id).length > 0)
        throw new HttpError("Mailbox is not empty.", 409);
      boxes = boxes.filter((b) => b.id !== id);
    },
  };
  return api;
}

const Module = ({ api }: { api: MailApi }) => (
  <StoryWrapper data={{}}>
    <MailModule api={api} />
  </StoryWrapper>
);

describe("Mail module", () => {
  it("shows the folders with their counters and the open folder's messages as sender, subject, preview and date", async () => {
    const screen = await render(
      <Module
        api={fakeApi([
          message("m1", "Quote", "inbox"),
          message("m2", "Invoice", "inbox", { keywords: { $seen: true } }),
        ])}
      />,
    );

    await expect
      .element(screen.getByRole("button", { name: /Inbox.*1 unread of 2/ }))
      .toBeVisible();
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    await expect
      .element(screen.getByText("Ada Lovelace").first())
      .toBeVisible();
    await expect
      .element(screen.getByText("Jan 10, 2026").first())
      .toBeVisible();
  });

  it("marks a selected message as read and the change stays after the list reloads", async () => {
    const screen = await render(
      <Module api={fakeApi([message("m1", "Quote", "inbox")])} />,
    );
    await expect.element(screen.getByText("(unread)")).toBeInTheDocument();

    await page.getByRole("checkbox", { name: "Select message Quote" }).click();
    await page.getByRole("button", { name: "Read", exact: true }).click();

    await expect.element(screen.getByText("(unread)")).not.toBeInTheDocument();
    await expect.element(screen.getByRole("toolbar")).toHaveFocus();
    await expect
      .element(screen.getByRole("button", { name: /Inbox.*0 unread of 1/ }))
      .toBeVisible();
  });

  it("moves a message to another folder with one pick and updates the counters", async () => {
    const screen = await render(
      <Module api={fakeApi([message("m1", "Quote", "inbox")])} />,
    );
    await page.getByRole("checkbox", { name: "Select message Quote" }).click();

    await page
      .getByRole("combobox", { name: "Move to" })
      .selectOptions("clients");

    await expect
      .element(screen.getByText("This folder is empty."))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: /Clients.*1 unread of 1/ }))
      .toBeVisible();
  });

  it("sends a message to the Trash, then deletes it for good from the Trash", async () => {
    const screen = await render(
      <Module api={fakeApi([message("m1", "Quote", "inbox")])} />,
    );
    await page.getByRole("checkbox", { name: "Select message Quote" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect
      .element(screen.getByText("This folder is empty."))
      .toBeVisible();

    await page.getByRole("button", { name: /^Trash/ }).click();
    await page.getByRole("checkbox", { name: "Select message Quote" }).click();
    await page.getByRole("button", { name: "Delete permanently" }).click();

    await expect
      .element(screen.getByText("This folder is empty."))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: /Trash.*0 unread of 0/ }))
      .toBeVisible();
  });

  it("returns the matches of a search over the whole mailbox", async () => {
    const screen = await render(
      <Module
        api={fakeApi([
          message("m1", "Quote", "inbox"),
          message("m2", "Invoice", "clients"),
        ])}
      />,
    );

    await page
      .getByRole("searchbox", { name: "Search messages" })
      .fill("invoice");
    await userEvent.keyboard("{Enter}");

    await expect.element(screen.getByText("Preview of Invoice")).toBeVisible();
    await expect
      .element(screen.getByText("Preview of Quote"))
      .not.toBeInTheDocument();
  });

  it("pages a long folder", async () => {
    const many = Array.from({ length: 120 }, (_, i) =>
      message(`m${i}`, `Bulk ${i}`, "inbox"),
    );
    const screen = await render(<Module api={fakeApi(many)} />);

    await expect.element(screen.getByText("1 to 50 of 120")).toBeVisible();
    await page.getByRole("button", { name: "Next" }).click();
    await expect.element(screen.getByText("51 to 100 of 120")).toBeVisible();
    await page.getByRole("button", { name: "Next" }).click();
    await expect.element(screen.getByText("101 to 120 of 120")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Next" }))
      .toBeDisabled();
  });

  it("creates, renames and unsubscribes a folder, each shown at once", async () => {
    const screen = await render(<Module api={fakeApi([])} />);

    await page.getByLabelText("New folder").fill("Projects");
    await page.getByRole("button", { name: "Create" }).click();
    await expect
      .element(screen.getByRole("button", { name: /^Projects/ }))
      .toBeVisible();

    await page.getByRole("button", { name: /^Projects/ }).click();
    await page.getByLabelText('Rename "Projects"').fill("Deals");
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    await expect
      .element(screen.getByRole("button", { name: /^Deals/ }))
      .toBeVisible();

    await page.getByRole("checkbox", { name: "Subscribed folder" }).click();
    await expect
      .element(screen.getByText("(not subscribed)"))
      .toBeInTheDocument();
  });

  it("shows the refusal when a folder that holds messages is deleted", async () => {
    const screen = await render(
      <Module api={fakeApi([message("m1", "Quote", "inbox")])} />,
    );

    await page.getByRole("button", { name: 'Delete folder "Inbox"' }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Mailbox is not empty.");
    await expect
      .element(screen.getByRole("button", { name: /^Inbox/ }))
      .toBeVisible();
  });
});
