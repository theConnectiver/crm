import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { HttpError } from "ra-core";
import { useLocation } from "react-router";
import { vi } from "vitest";

import { StoryWrapper } from "@/test/StoryWrapper";
import { MailModule } from "./MailModule";
import type { MailApi, MailMessage, Mailbox } from "./mailbox-switch/mailApi";
import type {
  ComposeApi,
  ComposeBody,
  DraftView,
  Prefill,
} from "./compose/composeApi";
import type { MessageContent, ReaderApi } from "./reader/readerApi";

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

const content = (id: string, subject: string): MessageContent => ({
  id,
  threadId: null,
  subject,
  from: [{ name: "Ada Lovelace", email: "ada@analytical.example" }],
  to: [{ name: null, email: "me@example.test" }],
  cc: [],
  replyTo: [],
  receivedAt: "2026-01-10T10:00:00Z",
  document: `<p>Body of ${subject}</p>`,
  text: `Body of ${subject}`,
  remoteImages: 0,
  imagesShown: false,
  attachments: [],
});

const fakeReader = (): ReaderApi => ({
  getContent: async (_acc, id) =>
    content(id, id === "m1" ? "Quote" : "Invoice"),
  getThread: async () => ({ threadId: "t", items: [] }),
});

// Two messages in one conversation, so the thread view (rows and buttons) shows.
const threadedReader = (): ReaderApi => ({
  getContent: async (_acc, id) => ({
    ...content(id, id === "m1" ? "Quote" : "Invoice"),
    threadId: "t1",
  }),
  getThread: async () => ({
    threadId: "t1",
    items: ["m1", "m0"].map((id) => ({
      id,
      from: [{ name: "Ada Lovelace", email: "ada@analytical.example" }],
      subject: "Quote",
      preview: `Thread preview ${id}`,
      receivedAt: "2026-01-10T10:00:00Z",
      keywords: {},
      hasAttachment: false,
    })),
  }),
});

// Ring width classes on any control inside the pane. The pane carries the one
// focus outline, so a control may only zero its ring (`focus-visible:ring-0`).
function visibleRingTokens(pane: Element): string[] {
  return [...pane.querySelectorAll("*")].flatMap((el) =>
    [...el.classList].filter(
      (token) =>
        /^focus-visible:ring(-\d+)?$/.test(token) &&
        token !== "focus-visible:ring-0",
    ),
  );
}

function fakeCompose() {
  const drafts: DraftView[] = [];
  const sends: ComposeBody[] = [];
  const api: ComposeApi = {
    identities: async () => ({
      identities: [
        { id: "i1", name: "Me", email: "me@example.test", signatureHtml: "" },
      ],
      limits: {
        attachmentMaxBytes: 1_000_000,
        maxRecipients: 10,
        maxAttachments: 5,
      },
    }),
    suggest: async () => [],
    replyPrefill: async (_a, _id, mode): Promise<Prefill> => ({
      mode,
      identityId: "i1",
      to:
        mode === "forward"
          ? []
          : [{ name: "Ada Lovelace", email: "ada@analytical.example" }],
      cc: [],
      subject: mode === "forward" ? "Tr: Quote" : "Re: Quote",
      quoteHtml: "<p>Quoted</p>",
      quoteAuthor: "Ada Lovelace",
      quoteDate: "2026-01-10T10:00:00Z",
      attachments: [],
    }),
    readDraft: async () => {
      throw new HttpError("Not found.", 404);
    },
    saveDraft: async (_a, body) => {
      drafts.push({ ...body, id: "d1", identityId: body.identityId });
      return { id: "d1" };
    },
    send: async (_a, body) => {
      sends.push(body);
      return { id: "s1", submissionId: "sub1" };
    },
    upload: async () => {
      throw new Error("unused");
    },
  };
  return { api, drafts, sends };
}

const Where = () => {
  const { search } = useLocation();
  return <output aria-label="address">{search}</output>;
};

const Module = ({
  api,
  composeApi,
  readerApi,
  entries,
}: {
  api: MailApi;
  composeApi?: ComposeApi;
  readerApi?: ReaderApi;
  entries?: string[];
}) => (
  <StoryWrapper data={{}} initialEntries={entries}>
    <MailModule
      api={api}
      readerApi={readerApi ?? fakeReader()}
      composeApi={composeApi}
    />
    <Where />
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

  describe("reader and composer", () => {
    const inbox = () => fakeApi([message("m1", "Quote", "inbox")]);

    it("opens a message in the reader and keeps it in the address", async () => {
      const screen = await render(<Module api={inbox()} />);

      await page.getByRole("button", { name: "Quote", exact: true }).click();

      await expect
        .element(screen.getByRole("heading", { name: "Quote" }))
        .toBeVisible();
      await expect
        .element(screen.getByLabelText("address"))
        .toHaveTextContent("?message=m1");
    });

    it("reopens the message named by the address after a reload", async () => {
      const screen = await render(
        <Module api={inbox()} entries={["/?message=m1"]} />,
      );

      await expect
        .element(screen.getByRole("heading", { name: "Quote" }))
        .toBeVisible();
    });

    it("opens the composer for a reply with the recipient and the Re: subject", async () => {
      const screen = await render(
        <Module api={inbox()} composeApi={fakeCompose().api} />,
      );
      await page.getByRole("button", { name: "Quote", exact: true }).click();

      await page.getByRole("button", { name: "Reply", exact: true }).click();

      await expect
        .element(screen.getByRole("textbox", { name: "Subject" }))
        .toHaveValue("Re: Quote");
      await expect
        .element(
          screen.getByRole("button", {
            name: "Remove ada@analytical.example",
          }),
        )
        .toBeVisible();
    });

    it("opens the composer for a forward with the forwarded-message heading", async () => {
      const screen = await render(
        <Module api={inbox()} composeApi={fakeCompose().api} />,
      );
      await page.getByRole("button", { name: "Quote", exact: true }).click();

      await page.getByRole("button", { name: "Forward" }).click();

      await expect
        .element(screen.getByRole("textbox", { name: "Subject" }))
        .toHaveValue("Tr: Quote");
      // The heading is written by the app (quotedBody), not by the prefill.
      await expect
        .element(screen.getByText(/Forwarded message.*From: Ada Lovelace/))
        .toBeVisible();
    });

    it("opens an empty composer from New message", async () => {
      const screen = await render(
        <Module api={inbox()} composeApi={fakeCompose().api} />,
      );

      await page.getByRole("button", { name: "New message" }).click();

      await expect
        .element(screen.getByRole("textbox", { name: "Subject" }))
        .toHaveValue("");
      await expect
        .element(screen.getByRole("button", { name: "Reply", exact: true }))
        .not.toBeInTheDocument();
    });

    it("closes the composer after a send and shows the confirmation", async () => {
      const compose = fakeCompose();
      const screen = await render(
        <Module api={inbox()} composeApi={compose.api} />,
      );
      await page.getByRole("button", { name: "Quote", exact: true }).click();
      await page.getByRole("button", { name: "Reply", exact: true }).click();
      await expect
        .element(screen.getByRole("textbox", { name: "Subject" }))
        .toHaveValue("Re: Quote");

      await page.getByRole("button", { name: "Send" }).click();

      await expect.element(screen.getByText("Message sent.")).toBeVisible();
      await expect
        .element(screen.getByRole("textbox", { name: "Subject" }))
        .not.toBeInTheDocument();
      expect(compose.sends).toHaveLength(1);
    });

    it("refreshes the list after a draft is saved", async () => {
      const compose = fakeCompose();
      const api = inbox();
      const list = vi.spyOn(api, "listMessages");
      const screen = await render(
        <Module api={api} composeApi={compose.api} />,
      );
      await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
      const before = list.mock.calls.length;
      await page.getByRole("button", { name: "New message" }).click();

      await page.getByRole("textbox", { name: "Subject" }).fill("Hello");
      await page.getByRole("button", { name: "Close" }).click();

      await vi.waitFor(() =>
        expect(list.mock.calls.length).toBeGreaterThan(before),
      );
      expect(compose.drafts.at(-1)?.subject).toBe("Hello");
    });

    it("on a phone shows one pane at a time, moves focus into the reader, and on Back returns it to the subject that was open", async () => {
      await page.viewport(375, 667);
      try {
        const screen = await render(<Module api={inbox()} />);
        await page.getByRole("button", { name: "Quote", exact: true }).click();
        await expect
          .element(screen.getByRole("heading", { name: "Quote" }))
          .toBeVisible();
        await expect
          .element(screen.getByText("Preview of Quote"))
          .not.toBeVisible();
        await expect
          .element(screen.getByRole("region", { name: "Message detail" }))
          .toHaveFocus();

        await page.getByRole("button", { name: "Back" }).click();

        await expect
          .element(screen.getByText("Preview of Quote"))
          .toBeVisible();
        await expect
          .element(screen.getByLabelText("address"))
          .not.toHaveTextContent("message=");
        await expect
          .element(screen.getByRole("region", { name: "Message detail" }))
          .not.toBeInTheDocument();
        await expect
          .element(screen.getByRole("button", { name: "Quote", exact: true }))
          .toHaveFocus();
      } finally {
        await page.viewport(1280, 800);
      }
    });

    it("moves focus into the reader when a message opens", async () => {
      const screen = await render(<Module api={inbox()} />);

      await page.getByRole("button", { name: "Quote", exact: true }).click();

      await expect
        .element(screen.getByRole("region", { name: "Message detail" }))
        .toHaveFocus();
    });

    it("returns focus to Reply when the reply is closed", async () => {
      const screen = await render(
        <Module api={inbox()} composeApi={fakeCompose().api} />,
      );
      await page.getByRole("button", { name: "Quote", exact: true }).click();
      await page.getByRole("button", { name: "Reply", exact: true }).click();
      await expect
        .element(screen.getByRole("textbox", { name: "Subject" }))
        .toHaveValue("Re: Quote");

      await page.getByRole("button", { name: "Close" }).click();

      await expect
        .element(screen.getByRole("button", { name: "Reply", exact: true }))
        .toHaveFocus();
    });

    it("returns focus to Reply after the reply is sent", async () => {
      const screen = await render(
        <Module api={inbox()} composeApi={fakeCompose().api} />,
      );
      await page.getByRole("button", { name: "Quote", exact: true }).click();
      await page.getByRole("button", { name: "Reply", exact: true }).click();
      await expect
        .element(screen.getByRole("textbox", { name: "Subject" }))
        .toHaveValue("Re: Quote");

      await page.getByRole("button", { name: "Send" }).click();

      await expect.element(screen.getByText("Message sent.")).toBeVisible();
      // Sending closes the composer like Close does: the address drops `compose`.
      await expect
        .element(screen.getByLabelText("address"))
        .not.toHaveTextContent("compose=");
      await expect
        .element(screen.getByRole("textbox", { name: "Subject" }))
        .not.toBeInTheDocument();
      await expect
        .element(screen.getByRole("button", { name: "Reply", exact: true }))
        .toHaveFocus();
    });

    it("returns focus to New message when the empty composer is closed", async () => {
      const screen = await render(
        <Module api={inbox()} composeApi={fakeCompose().api} />,
      );
      await page.getByRole("button", { name: "New message" }).click();
      await expect
        .element(screen.getByRole("textbox", { name: "Subject" }))
        .toBeVisible();

      await page.getByRole("button", { name: "Close" }).click();

      await expect
        .element(screen.getByRole("button", { name: "New message" }))
        .toHaveFocus();
    });

    it("closes the open message when another mailbox is picked", async () => {
      const base = inbox();
      const api: MailApi = {
        ...base,
        listAccounts: async () => [
          { accountId: "acc", email: "me@example.test" },
          { accountId: "acc2", email: "other@example.test" },
        ],
      };
      const screen = await render(<Module api={api} />);
      await page.getByRole("button", { name: "Quote", exact: true }).click();
      await expect
        .element(screen.getByLabelText("address"))
        .toHaveTextContent("?message=m1");

      await page.getByRole("combobox", { name: "Mailbox" }).click();
      await page.getByRole("option", { name: "other@example.test" }).click();

      await expect
        .element(screen.getByLabelText("address"))
        .not.toHaveTextContent("message=");
      await expect
        .element(screen.getByRole("region", { name: "Message detail" }))
        .not.toBeInTheDocument();
    });

    it("keeps one focus outline in the detail pane, on the pane, for a thread and for the composer", async () => {
      const nestedRing =
        '[class*="focus-within:ring"], input[class*="focus-visible:ring"]';
      const base = fakeCompose().api;
      // Two identities, so the sender picker renders as a Select trigger.
      const composeApi: ComposeApi = {
        ...base,
        identities: async (accountId) => ({
          ...(await base.identities(accountId)),
          identities: [
            {
              id: "i1",
              name: "Me",
              email: "me@example.test",
              signatureHtml: "",
            },
            {
              id: "i2",
              name: "Team",
              email: "team@example.test",
              signatureHtml: "",
            },
          ],
        }),
      };
      const screen = await render(
        <Module
          api={inbox()}
          readerApi={threadedReader()}
          composeApi={composeApi}
        />,
      );
      await page.getByRole("button", { name: "Quote", exact: true }).click();
      await expect
        .element(screen.getByRole("region", { name: "Message detail" }))
        .toBeVisible();
      const pane = await screen
        .getByRole("region", { name: "Message detail" })
        .element();
      await expect.element(screen.getByText("Thread preview m0")).toBeVisible();
      expect(pane.querySelectorAll(nestedRing)).toHaveLength(0);
      expect(visibleRingTokens(pane)).toEqual([]);

      await page.getByRole("button", { name: "Reply", exact: true }).click();
      await expect
        .element(screen.getByRole("textbox", { name: "Subject" }))
        .toBeVisible();
      await expect
        .element(page.getByRole("combobox", { name: "From" }))
        .toBeVisible();
      expect(pane.querySelectorAll(nestedRing)).toHaveLength(0);
      expect(visibleRingTokens(pane)).toEqual([]);
    });
  });
});
