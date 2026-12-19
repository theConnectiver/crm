import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { HttpError } from "ra-core";
import { useLocation } from "react-router";
import { afterEach, vi } from "vitest";
import { useState, type ComponentProps } from "react";

import { StoryWrapper } from "@/test/StoryWrapper";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { MailModule } from "./MailModule";
import { writeMailDrag } from "./dragPayload";
import { createHttpClient } from "../providers/http/httpClient";
import {
  createMailApi,
  type MailApi,
  type MailMessage,
  type Mailbox,
} from "./mailbox-switch/mailApi";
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
    folder("archive", "Archive", "archive", 2),
    folder("clients", "Clients", null, 5),
    folder("trash", "Trash", "trash", 4),
    folder("junk", "Junk", "junk", 3),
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
        )
        // The server runs the advanced filters over the whole folder.
        .filter((m) => !q.hasAttachment || m.hasAttachment)
        .filter((m) => !q.unread || !m.keywords.$seen)
        .filter((m) => !q.starred || m.keywords.$flagged)
        .filter(
          (m) =>
            !q.from ||
            m.from.some((a) =>
              `${a.name ?? ""} ${a.email}`
                .toLowerCase()
                .includes(q.from!.toLowerCase()),
            ),
        );
      const position = q.position ?? 0;
      return {
        total: found.length,
        position,
        items: found.slice(position, position + (q.limit ?? 50)),
      };
    },
    listUnified: async () => {
      const items = inBox("inbox").map((m) => ({ ...m, accountId: "acc" }));
      return { total: items.length, position: 0, items };
    },
    act: async (_acc, { ids, action, mailboxId }) => {
      messages = messages.flatMap((m) => {
        if (!ids.includes(m.id)) return [m];
        if (action === "markRead")
          return [{ ...m, keywords: { ...m.keywords, $seen: true } }];
        if (action === "markUnread") return [{ ...m, keywords: {} }];
        if (action === "flag")
          return [{ ...m, keywords: { ...m.keywords, $flagged: true } }];
        if (action === "unflag") return [{ ...m, keywords: {} }];
        if (action === "archive")
          return [{ ...m, mailboxIds: { archive: true } }];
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
  getAppointments: async () => ({
    messageId: "m1",
    candidates: [],
    outcome: null,
  }),
  setOutcome: async () => {},
  clearOutcome: async () => {},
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
  getAppointments: async () => ({
    messageId: "m1",
    candidates: [],
    outcome: null,
  }),
  setOutcome: async () => {},
  clearOutcome: async () => {},
});

// Ring width classes on any control inside the pane. A control shows keyboard
// focus with its outline, so it may only zero its ring (`focus-visible:ring-0`).
function visibleRingTokens(pane: Element): string[] {
  return [...pane.querySelectorAll("*")].flatMap((el) =>
    [...el.classList].filter(
      (token) =>
        /^focus-visible:ring(-\d+)?$/.test(token) &&
        token !== "focus-visible:ring-0",
    ),
  );
}

// Focus frames on layout containers. UA 3 (amendment 2026-12-02): no pane,
// column, list, toolbar or window draws a focus outline or ring, whatever
// the way focus got there; only the control shows keyboard focus
// (`:focus-visible`). Checks the element, its ancestors, and any container
// inside it. Field boxes (one surface) may keep `:focus-within`.
const CONTAINERS =
  '[role="toolbar"],[role="list"],[role="dialog"],[role="region"],[role="navigation"],nav,section,aside,ul,ol,table';
function containerFrames(pane: Element): string[] {
  const holders = [
    ...pane.querySelectorAll(CONTAINERS),
    ...(function* () {
      for (let el: Element | null = pane; el; el = el.parentElement) yield el;
    })(),
  ];
  return holders.flatMap((el) =>
    [...el.classList].filter(
      (token) =>
        /^(focus-within|focus):(outline|ring)(-\d+)?$/.test(token) &&
        !token.endsWith("-0"),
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
  authProvider,
  noRetry,
  i18n,
}: {
  api: MailApi;
  composeApi?: ComposeApi;
  readerApi?: ReaderApi;
  entries?: string[];
  authProvider?: ComponentProps<typeof StoryWrapper>["authProvider"];
  noRetry?: boolean;
  i18n?: ComponentProps<typeof StoryWrapper>["i18nProvider"];
}) => (
  <StoryWrapper
    data={{}}
    initialEntries={entries}
    authProvider={authProvider}
    noRetry={noRetry}
    i18nProvider={i18n}
  >
    <MailModule
      api={api}
      readerApi={readerApi ?? fakeReader()}
      composeApi={composeApi}
    />
    <Where />
  </StoryWrapper>
);

describe("Mail module", () => {
  it("shows a readable sentence, never a catalogue key, when the server answers 500", async () => {
    const serverDown = createMailApi(
      createHttpClient({
        fetchImpl: async () =>
          new Response("{}", {
            status: 500,
            statusText: "Internal Server Error",
          }),
      }),
    );
    const failing = {
      ...fakeApi([message("m1", "Quote", "inbox")]),
      listMessages: serverDown.listMessages,
    };
    await i18nProvider.changeLocale("fr");
    try {
      await render(<Module api={failing} noRetry i18n={i18nProvider} />);

      await expect
        .poll(() => document.body.textContent, { timeout: 2_000 })
        .toMatch(/serveur\s+a\s+rencontr/);
      expect(document.body.textContent).not.toContain("crm.errors.");
    } finally {
      await i18nProvider.changeLocale("en");
    }
  });

  it("shows the folders with their counters and the open folder's messages as sender, subject, preview and date", async () => {
    const lastYear = new Date().getFullYear() - 1;
    const screen = await render(
      <Module
        api={fakeApi([
          message("m1", "Quote", "inbox", {
            receivedAt: `${lastYear}-01-10T12:00:00Z`,
          }),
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
      .element(screen.getByText(`Jan 10, ${lastYear}`).first())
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

  it("archives a message dragged from the list onto the Archive folder", async () => {
    const screen = await render(
      <Module api={fakeApi([message("m1", "Quote", "inbox")])} />,
    );
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    const transfer = new DataTransfer();
    page
      .getByRole("listitem")
      .filter({ hasText: "Quote" })
      .element()
      .dispatchEvent(
        new DragEvent("dragstart", { bubbles: true, dataTransfer: transfer }),
      );

    page
      .getByRole("button", { name: /Archive/ })
      .first()
      .element()
      .dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );

    await expect
      .element(screen.getByText("This folder is empty."))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: /Archive.*1 unread of 1/ }))
      .toBeVisible();
  });

  describe("mail drops on folders", () => {
    const fire = (el: Element, type: string, transfer: DataTransfer) =>
      el.dispatchEvent(
        new DragEvent(type, {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    const dragRow = (subject: string) => {
      const transfer = new DataTransfer();
      fire(
        page.getByRole("listitem").filter({ hasText: subject }).element(),
        "dragstart",
        transfer,
      );
      return transfer;
    };
    const dropOn = (name: RegExp, transfer: DataTransfer) =>
      fire(
        page.getByRole("button", { name }).first().element(),
        "drop",
        transfer,
      );

    it("moves a dragged message to the folder it is dropped on", async () => {
      // Arrange
      const api = fakeApi([message("m1", "Quote", "inbox")]);
      const act = vi.spyOn(api, "act");
      const screen = await render(<Module api={api} />);
      await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
      // Act
      dropOn(/^Clients/, dragRow("Quote"));
      // Assert
      await expect
        .element(screen.getByText("This folder is empty."))
        .toBeVisible();
      expect(act).toHaveBeenCalledWith(
        "acc",
        expect.objectContaining({
          ids: ["m1"],
          action: "move",
          mailboxId: "clients",
        }),
      );
      await expect
        .element(screen.getByRole("button", { name: /Clients.*1 unread of 1/ }))
        .toBeVisible();
    });

    it("does nothing when a message is dropped on the folder it is already in", async () => {
      const api = fakeApi([message("m1", "Quote", "inbox")]);
      const act = vi.spyOn(api, "act");
      const screen = await render(<Module api={api} />);
      await expect.element(screen.getByText("Preview of Quote")).toBeVisible();

      dropOn(/^Inbox/, dragRow("Quote"));

      await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
      expect(act).not.toHaveBeenCalled();
      expect(document.body.textContent).not.toMatch(/archived|Undo/);
    });

    it("carries the whole selection when a selected row is dragged, and moves all of it", async () => {
      const api = fakeApi([
        message("m1", "Quote", "inbox"),
        message("m2", "Invoice", "inbox"),
        message("m3", "Newsletter", "inbox"),
      ]);
      const act = vi.spyOn(api, "act");
      const screen = await render(<Module api={api} />);
      await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
      await page
        .getByRole("checkbox", { name: "Select message Quote" })
        .click();
      await page
        .getByRole("checkbox", { name: "Select message Invoice" })
        .click();

      dropOn(/^Clients/, dragRow("Quote"));

      await expect
        .element(screen.getByRole("button", { name: /Clients.*2 unread of 2/ }))
        .toBeVisible();
      expect(act).toHaveBeenCalledWith(
        "acc",
        expect.objectContaining({
          ids: expect.arrayContaining(["m1", "m2"]),
          action: "move",
        }),
      );
      await expect
        .element(screen.getByText("Preview of Newsletter"))
        .toBeVisible();
    });

    it("drags only the row itself when it is not part of the selection", async () => {
      const api = fakeApi([
        message("m1", "Quote", "inbox"),
        message("m2", "Invoice", "inbox"),
      ]);
      const act = vi.spyOn(api, "act");
      const screen = await render(<Module api={api} />);
      await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
      await page
        .getByRole("checkbox", { name: "Select message Quote" })
        .click();

      dropOn(/^Clients/, dragRow("Invoice"));

      await expect
        .element(screen.getByRole("button", { name: /Clients.*1 unread of 1/ }))
        .toBeVisible();
      expect(act).toHaveBeenCalledWith(
        "acc",
        expect.objectContaining({ ids: ["m2"] }),
      );
    });

    it("refuses a drop from another account with an error and sends nothing", async () => {
      const api = fakeApi([message("m1", "Quote", "inbox")]);
      const act = vi.spyOn(api, "act");
      const screen = await render(<Module api={api} />);
      await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
      const foreign = new DataTransfer();
      writeMailDrag(foreign, {
        v: 1,
        accountId: "other-account",
        messages: [{ id: "m1", threadId: null, subject: "Quote" }],
      });

      dropOn(/^Clients/, foreign);

      await expect
        .element(screen.getByText("Cannot move the message to another mailbox"))
        .toBeVisible();
      expect(act).not.toHaveBeenCalled();
    });

    it("shows an error toast when the drop cannot be saved", async () => {
      const api = fakeApi([message("m1", "Quote", "inbox")]);
      api.act = vi.fn(async () => {
        throw new HttpError("Server down", 500);
      });
      const screen = await render(<Module api={api} />);
      await expect.element(screen.getByText("Preview of Quote")).toBeVisible();

      dropOn(/^Clients/, dragRow("Quote"));

      await expect
        .element(screen.getByText("Could not move the messages"))
        .toBeVisible();
      await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    });
  });

  it("sends a message to the Trash, then deletes it for good from the Trash once the toast expires", async () => {
    const api = fakeApi([message("m1", "Quote", "inbox")]);
    const act = vi.spyOn(api, "act");
    const screen = await render(<Module api={api} />);
    await page.getByRole("checkbox", { name: "Select message Quote" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect
      .element(screen.getByText("This folder is empty."))
      .toBeVisible();

    await page.getByRole("button", { name: /^Trash/ }).click();
    await page.getByRole("checkbox", { name: "Select message Quote" }).click();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await page.getByRole("button", { name: "Delete permanently" }).click();
      await expect
        .element(screen.getByText("This folder is empty."))
        .toBeVisible();
      // Held back: nothing is sent while the "Undo" toast is up.
      expect(act).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ action: "destroy" }),
      );
      await vi.advanceTimersByTimeAsync(6000);
    } finally {
      vi.useRealTimers();
    }
    await expect
      .element(screen.getByRole("button", { name: /Trash.*0 unread of 0/ }))
      .toBeVisible();
    expect(act).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ ids: ["m1"], action: "destroy" }),
    );
  });

  it("sends the held-back permanent delete when the mail page is left before the toast expires", async () => {
    const api = fakeApi([message("m1", "Quote", "trash")]);
    const act = vi.spyOn(api, "act");
    const screen = await render(<Module api={api} />);
    await page.getByRole("button", { name: /^Trash/ }).click();
    await page.getByRole("checkbox", { name: "Select message Quote" }).click();
    await page.getByRole("button", { name: "Delete permanently" }).click();
    await expect
      .element(screen.getByText("This folder is empty."))
      .toBeVisible();

    await screen.unmount();

    await vi.waitFor(() =>
      expect(act).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ ids: ["m1"], action: "destroy" }),
      ),
    );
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

  it("stops the merged inbox pager at the server's position limit", async () => {
    const many = Array.from({ length: 1200 }, (_, i) =>
      message(`m${i}`, `Bulk ${i}`, "inbox"),
    );
    const base = fakeApi([]);
    const api: MailApi = {
      ...base,
      listAccounts: async () => [
        { accountId: "acc", email: "me@example.test" },
        { accountId: "acc2", email: "two@example.test" },
      ],
      listUnified: async (q) => {
        const position = q?.position ?? 0;
        if (position > 1000) throw new HttpError("Bad request", 400);
        return {
          total: many.length,
          position,
          items: many
            .slice(position, position + 50)
            .map((m) => ({ ...m, accountId: "acc" })),
        };
      },
    };
    const screen = await render(<Module api={api} />);
    await page.getByRole("button", { name: /^All inboxes/ }).click();
    await expect.element(screen.getByText("1 to 50 of 1200")).toBeVisible();
    for (let i = 1; i <= 20; i++) {
      await page.getByRole("button", { name: "Next" }).click();
      await expect
        .element(screen.getByText(`${i * 50 + 1} to ${i * 50 + 50} of 1200`))
        .toBeVisible();
    }
    await expect
      .element(screen.getByText("1001 to 1050 of 1200"))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Next" }))
      .toBeDisabled();
  });

  it("shows no standing folder form: no New folder field, Rename or Delete folder control until a menu is opened", async () => {
    const screen = await render(
      <Module api={fakeApi([message("m1", "Quote", "inbox")])} />,
    );
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();

    await expect
      .element(page.getByRole("textbox", { name: "Folder name" }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Rename", exact: true }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByText(/Delete folder/))
      .not.toBeInTheDocument();
  });

  it("creates, renames and unsubscribes a folder from the menus, each shown at once", async () => {
    const screen = await render(<Module api={fakeApi([])} />);

    await page.getByRole("button", { name: "New folder" }).click();
    await page.getByRole("textbox", { name: "Folder name" }).fill("Projects");
    await page.getByRole("button", { name: "Create" }).click();
    await expect
      .element(screen.getByRole("button", { name: /^Projects/ }))
      .toBeVisible();

    await page
      .getByRole("button", { name: 'Folder actions "Projects"' })
      .click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Folder name" }).fill("Deals");
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    await expect
      .element(screen.getByRole("button", { name: /^Deals/ }))
      .toBeVisible();

    await page.getByRole("button", { name: 'Folder actions "Deals"' }).click();
    await page
      .getByRole("menuitemcheckbox", { name: "Subscribed folder" })
      .click();
    await expect
      .element(screen.getByText("(not subscribed)"))
      .toBeInTheDocument();
  });

  it("shows the refusal when a folder that holds messages is deleted", async () => {
    const screen = await render(
      <Module api={fakeApi([message("m1", "Quote", "inbox")])} />,
    );

    await page.getByRole("button", { name: 'Folder actions "Inbox"' }).click();
    await page.getByRole("menuitem", { name: 'Delete folder "Inbox"' }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Mailbox is not empty.");
    await expect
      .element(screen.getByRole("button", { name: /^Inbox/ }))
      .toBeVisible();
  });

  it("acts on three selected messages at once and each one changes", async () => {
    const screen = await render(
      <Module
        api={fakeApi([
          message("m1", "One", "inbox"),
          message("m2", "Two", "inbox"),
          message("m3", "Three", "inbox"),
          message("m4", "Four", "inbox"),
        ])}
      />,
    );
    await page.getByRole("checkbox", { name: "Select message One" }).click();
    await page.getByRole("checkbox", { name: "Select message Two" }).click();
    await page.getByRole("checkbox", { name: "Select message Three" }).click();
    await expect.element(screen.getByText("3 selected")).toBeVisible();

    await page.getByRole("button", { name: "Junk", exact: true }).click();

    await expect
      .element(screen.getByRole("button", { name: /Junk.*3 unread of 3/ }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: /Inbox.*1 unread of 1/ }))
      .toBeVisible();
    await expect.element(screen.getByText("Preview of Four")).toBeVisible();
    await expect
      .element(screen.getByText("Preview of One"))
      .not.toBeInTheDocument();
  });

  it("flags a message with its star and the flag stays after the list reloads", async () => {
    const screen = await render(
      <Module api={fakeApi([message("m1", "Quote", "inbox")])} />,
    );
    const star = screen.getByRole("button", {
      name: "Add a star to this message",
    });
    await expect.element(star).toHaveAttribute("aria-pressed", "false");

    await star.click();

    await expect.element(star).toHaveAttribute("aria-pressed", "true");
  });

  it("asks the server for the advanced search filters and shows what it returns", async () => {
    const screen = await render(
      <Module
        api={fakeApi([
          message("m1", "Quote", "inbox"),
          message("m2", "Invoice", "inbox", {
            hasAttachment: true,
            from: [{ name: "Grace Hopper", email: "grace@navy.example" }],
          }),
        ])}
      />,
    );
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    await page.getByRole("button", { name: "Advanced search" }).click();

    await page.getByRole("textbox", { name: "From" }).fill("hopper");
    await expect.element(screen.getByText("Preview of Invoice")).toBeVisible();
    await expect
      .element(screen.getByText("Preview of Quote"))
      .not.toBeInTheDocument();

    await page.getByRole("button", { name: "Reset" }).click();
    await page.getByText("With an attachment").click();
    await expect.element(screen.getByText("Preview of Invoice")).toBeVisible();
    await expect
      .element(screen.getByText("Preview of Quote"))
      .not.toBeInTheDocument();
  });

  it("returns to the first page when a filter changes", async () => {
    const many = Array.from({ length: 120 }, (_, i) =>
      message(`m${i}`, `Bulk ${i}`, "inbox", {
        hasAttachment: i === 5 || i === 90,
      }),
    );
    const screen = await render(<Module api={fakeApi(many)} />);
    await expect.element(screen.getByText("1 to 50 of 120")).toBeVisible();
    await page.getByRole("button", { name: "Next" }).click();
    await expect.element(screen.getByText("51 to 100 of 120")).toBeVisible();

    await page.getByRole("button", { name: "Advanced search" }).click();
    await page.getByText("With an attachment").click();

    await expect.element(screen.getByText("1 to 2 of 2")).toBeVisible();
  });

  it("draws no focus outline on any pane, and a mouse click inside one leaves it unframed", async () => {
    const screen = await render(
      <Module api={fakeApi([message("m1", "Quote", "inbox")])} />,
    );
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    const panes = [
      await screen
        .getByRole("navigation", { name: "Mailboxes and folders" })
        .element(),
      await screen.getByRole("region", { name: "Messages" }).element(),
    ];

    await page.getByRole("button", { name: "Quote", exact: true }).click();

    for (const pane of panes) {
      expect(containerFrames(pane)).toEqual([]);
      const style = getComputedStyle(pane);
      expect(style.outlineStyle).toBe("none");
      expect(style.boxShadow).toBe("none");
    }
  });

  describe("reader and composer", () => {
    const inbox = () => fakeApi([message("m1", "Quote", "inbox")]);
    afterEach(async () => {
      await page.viewport(1280, 800);
    });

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

    it("reads an unread message once when it is opened, and the folder count goes down", async () => {
      const api = inbox();
      const act = vi.spyOn(api, "act");
      const screen = await render(<Module api={api} />);
      await expect
        .element(page.getByRole("button", { name: "Inbox 1 unread of 1" }))
        .toBeVisible();

      await page.getByRole("button", { name: "Quote", exact: true }).click();

      await expect
        .element(screen.getByRole("heading", { name: "Quote" }))
        .toBeVisible();
      await vi.waitFor(() =>
        expect(
          act.mock.calls.filter(([, body]) => body.action === "markRead"),
        ).toHaveLength(1),
      );
      await expect
        .element(page.getByRole("button", { name: "Inbox 0 unread of 1" }))
        .toBeVisible();
    });

    it("does not read the message again after the user marks it unread", async () => {
      const api = inbox();
      const act = vi.spyOn(api, "act");
      const screen = await render(<Module api={api} />);
      await page.getByRole("button", { name: "Quote", exact: true }).click();
      await expect
        .element(screen.getByRole("heading", { name: "Quote" }))
        .toBeVisible();
      await vi.waitFor(() => expect(act).toHaveBeenCalledTimes(1));

      await page.getByRole("button", { name: "Unread", exact: true }).click();

      await vi.waitFor(() => expect(act).toHaveBeenCalledTimes(2));
      await expect
        .element(page.getByRole("button", { name: "Inbox 1 unread of 1" }))
        .toBeVisible();
      expect(act.mock.calls.map(([, b]) => b.action)).toEqual([
        "markRead",
        "markUnread",
      ]);
    });

    it("does not read a message that is already read when it is opened", async () => {
      const api = fakeApi([
        message("m1", "Quote", "inbox", { keywords: { $seen: true } }),
      ]);
      const act = vi.spyOn(api, "act");
      const screen = await render(<Module api={api} />);

      await page.getByRole("button", { name: "Quote", exact: true }).click();

      await expect
        .element(screen.getByRole("heading", { name: "Quote" }))
        .toBeVisible();
      expect(act).not.toHaveBeenCalled();
    });

    it("does not read a read threaded message again after the user marks it unread", async () => {
      const api = fakeApi([
        message("m1", "Quote", "inbox", { keywords: { $seen: true } }),
      ]);
      const act = vi.spyOn(api, "act");
      const base = threadedReader();
      const reader: ReaderApi = {
        ...base,
        getThread: async (...args) => {
          const thread = await base.getThread(...args);
          return {
            ...thread,
            items: thread.items.map((m) => ({
              ...m,
              keywords: { $seen: true },
            })),
          };
        },
      };
      const screen = await render(<Module api={api} readerApi={reader} />);
      await page.getByRole("button", { name: "Quote", exact: true }).click();
      await expect
        .element(screen.getByRole("heading", { name: "Quote" }).first())
        .toBeVisible();

      await page.getByRole("button", { name: "Unread", exact: true }).click();

      await expect
        .element(page.getByRole("button", { name: "Inbox 1 unread of 1" }))
        .toBeVisible();
      expect(act.mock.calls.map(([, b]) => b.action)).toEqual(["markUnread"]);
    });

    it("reopens the message named by the address after a reload", async () => {
      const screen = await render(
        <Module api={inbox()} entries={["/?message=m1"]} />,
      );

      await expect
        .element(screen.getByRole("heading", { name: "Quote" }))
        .toBeVisible();
    });

    it("opens a pasted message link in the account named by the address, not the signed-in one", async () => {
      // Arrange: a cold load (unified inbox is off) with another account in the link.
      const reads: string[] = [];
      const reader = fakeReader();
      const api: MailApi = {
        ...inbox(),
        listAccounts: async () => [
          { accountId: "acc", email: "me@example.test" },
          { accountId: "acc2", email: "other@example.test" },
        ],
      };

      // Act
      const screen = await render(
        <Module
          api={api}
          readerApi={{
            ...reader,
            getContent: async (acc, id) => {
              reads.push(acc);
              return reader.getContent(acc, id);
            },
          }}
          entries={["/?message=m1&account=acc2"]}
        />,
      );

      // Assert
      await expect
        .element(screen.getByRole("heading", { name: "Quote" }))
        .toBeVisible();
      expect(new Set(reads)).toEqual(new Set(["acc2"]));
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

    it("opens the reply in the area pinned below the conversation, and moves focus into it", async () => {
      const screen = await render(
        <Module api={inbox()} composeApi={fakeCompose().api} />,
      );
      await page.getByRole("button", { name: "Quote", exact: true }).click();

      await page.getByRole("button", { name: "Reply", exact: true }).click();

      const subject = screen.getByRole("textbox", { name: "Subject" });
      await expect.element(subject).toHaveValue("Re: Quote");
      const dock = subject.element().closest("[data-reply-dock]");
      expect(dock).not.toBeNull();
      expect(getComputedStyle(dock!).position).toBe("sticky");
      await expect
        .poll(() => dock!.contains(document.activeElement))
        .toBe(true);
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

      await page
        .getByRole("button", { name: /^Inbox/ })
        .nth(1)
        .click();

      await expect
        .element(screen.getByLabelText("address"))
        .not.toHaveTextContent("message=");
      await expect
        .element(screen.getByRole("region", { name: "Message detail" }))
        .not.toBeInTheDocument();
    });

    it("draws no focus outline on the detail pane, a thread or the composer window: the controls inside show keyboard focus", async () => {
      await page.viewport(390, 844);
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

      expect(containerFrames(pane)).toEqual([]);

      await page.getByRole("button", { name: "Reply", exact: true }).click();
      await expect
        .element(screen.getByRole("textbox", { name: "Subject" }))
        .toBeVisible();
      await expect
        .element(page.getByRole("combobox", { name: "From" }))
        .toBeVisible();
      // The composer is its own window: it draws no outline, and nothing around its fields does.
      const window = await screen
        .getByRole("dialog", { name: "Writing a message" })
        .element();
      expect(window.className).not.toContain("focus-within");
      expect(window.querySelectorAll(nestedRing)).toHaveLength(0);
      expect(visibleRingTokens(window)).toEqual([]);
      expect(containerFrames(window)).toEqual([]);
      expect(pane.querySelectorAll(nestedRing)).toHaveLength(0);
    });

    it("shows the composer as a full-screen window on a phone, with the message behind it", async () => {
      await page.viewport(390, 844);
      const screen = await render(
        <Module api={inbox()} composeApi={fakeCompose().api} />,
      );
      await page.getByRole("button", { name: "Quote", exact: true }).click();

      await page.getByRole("button", { name: "Reply", exact: true }).click();

      await expect
        .element(screen.getByRole("dialog", { name: "Writing a message" }))
        .toBeVisible();
      await expect
        .element(screen.getByRole("heading", { name: "Quote" }))
        .toBeVisible();
    });

    it("opens a reply under the message inside the reading pane at 1440 px, with no window", async () => {
      await page.viewport(1440, 900);
      const screen = await render(
        <Module api={inbox()} composeApi={fakeCompose().api} />,
      );
      await page.getByRole("button", { name: "Quote", exact: true }).click();

      await page.getByRole("button", { name: "Reply", exact: true }).click();

      const pane = screen.getByRole("region", { name: "Message detail" });
      await expect
        .element(pane.getByRole("textbox", { name: "Subject" }))
        .toHaveValue("Re: Quote");
      expect(
        document.querySelector(
          '[role="dialog"][aria-label="Writing a message"]',
        ),
      ).toBeNull();
    });

    it("keeps the unsent reply as a draft when another message is opened", async () => {
      await page.viewport(1440, 900);
      const compose = fakeCompose();
      const screen = await render(
        <Module
          api={fakeApi([
            message("m1", "Quote", "inbox"),
            message("m2", "Other", "inbox"),
          ])}
          composeApi={compose.api}
        />,
      );
      await page.getByRole("button", { name: "Quote", exact: true }).click();
      await page.getByRole("button", { name: "Reply", exact: true }).click();
      await screen
        .getByRole("textbox", { name: "Subject" })
        .fill("Re: Quote, edited");

      await page.getByRole("button", { name: "Other", exact: true }).click();

      await vi.waitFor(() =>
        expect(compose.drafts.at(-1)?.subject).toBe("Re: Quote, edited"),
      );
      await expect
        .element(screen.getByLabelText("address"))
        .not.toHaveTextContent("compose=");
    });

    it("acts on the open message from the reading pane and closes it once it has left the folder", async () => {
      const screen = await render(<Module api={inbox()} />);
      await page.getByRole("button", { name: "Quote", exact: true }).click();
      await expect
        .element(screen.getByRole("heading", { name: "Quote" }))
        .toBeVisible();

      await page
        .getByRole("group", { name: "Message actions" })
        .getByRole("button", { name: "Delete", exact: true })
        .click();

      await expect
        .element(screen.getByText("This folder is empty."))
        .toBeVisible();
      await expect
        .element(screen.getByRole("region", { name: "Message detail" }))
        .not.toBeInTheDocument();
      await expect
        .element(screen.getByRole("button", { name: /Trash.*0 unread of 1/ }))
        .toBeVisible();
    });
  });
});

describe("Mail module, signed-in mailbox and phone widths", () => {
  const accountsOf = (api: MailApi): MailApi => ({
    ...api,
    listAccounts: async () => [
      { accountId: "acc-a", email: "a@example.test" },
      { accountId: "acc-b", email: "b@example.test" },
      { accountId: "acc-root", email: "root@example.test" },
    ],
  });

  it("opens the signed-in super-admin's own mailbox, not the first one the server lists", async () => {
    // Arrange: the server lists every user by address, the user is the last.
    const opened: string[] = [];
    const base = fakeApi([message("m1", "Quote", "inbox")]);
    const api = accountsOf({
      ...base,
      listMessages: async (accountId, query) => {
        opened.push(accountId);
        return base.listMessages(accountId, query);
      },
    });

    // Act
    const screen = await render(
      <Module
        api={api}
        authProvider={{
          getIdentity: async () => ({
            id: "Root@Example.test",
            fullName: "root@example.test",
          }),
        }}
      />,
    );

    // Assert
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    expect(opened).toEqual(["acc-root"]);
  });

  it("lists every mailbox, opens the picked one's folders, and sends from that mailbox's address", async () => {
    // Arrange: a super-admin with three boxes; each box has its own sender address.
    const opened: string[] = [];
    const base = fakeApi([message("m1", "Quote", "inbox")]);
    const api = accountsOf({
      ...base,
      listMailboxes: async (accountId) => {
        opened.push(accountId);
        return base.listMailboxes(accountId);
      },
    });
    const sentFrom: { accountId: string; identityId: string }[] = [];
    const compose = fakeCompose();
    const composeApi = {
      ...compose.api,
      identities: async (accountId: string) => ({
        ...(await compose.api.identities(accountId)),
        identities: [
          {
            id: `${accountId}-id`,
            name: accountId,
            email: `${accountId}@example.test`,
            signatureHtml: "",
          },
        ],
      }),
      send: async (accountId: string, body: ComposeBody) => {
        sentFrom.push({ accountId, identityId: body.identityId });
        return { id: "s1", submissionId: "sub1" };
      },
    };
    const screen = await render(
      <Module
        api={api}
        composeApi={composeApi}
        authProvider={{
          getIdentity: async () => ({
            id: "root@example.test",
            fullName: "root@example.test",
          }),
        }}
      />,
    );
    // Every mailbox shows in the sidebar, each with its own folders.
    await expect.element(screen.getByText("root@example.test")).toBeVisible();

    // Act
    const boxes = await page
      .getByRole("button", { name: /^Collapse mailbox / })
      .elements();
    await page
      .getByRole("button", { name: /^Inbox/ })
      .nth(1)
      .click();
    await page.getByRole("button", { name: "New message" }).click();
    await page.getByRole("combobox", { name: "To" }).fill("friend@example.org");
    await userEvent.keyboard("{Enter}");
    await page.getByRole("textbox", { name: "Subject" }).fill("Hello");
    await page.getByRole("button", { name: "Send" }).click();

    // Assert
    expect(boxes.map((o) => o.getAttribute("aria-label"))).toEqual([
      "Collapse mailbox a@example.test",
      "Collapse mailbox b@example.test",
      "Collapse mailbox root@example.test",
    ]);
    expect(opened).toContain("acc-root");
    expect(opened).toContain("acc-b");
    await expect.element(screen.getByText("Message sent.")).toBeVisible();
    expect(sentFrom).toEqual([{ accountId: "acc-b", identityId: "acc-b-id" }]);
  });

  it("shows Mailbox unavailable for the account whose folders fail, keeps the others usable, and retries only on a click", async () => {
    // Arrange: acc-b cannot list its mailboxes.
    const calls: string[] = [];
    const base = fakeApi([message("m1", "Quote", "inbox")]);
    const api = accountsOf({
      ...base,
      listMailboxes: async (accountId) => {
        calls.push(accountId);
        if (accountId === "acc-b") throw new HttpError("down", 500);
        return base.listMailboxes(accountId);
      },
    });

    // Act
    const screen = await render(<Module api={api} />);
    await expect.element(screen.getByText("Mailbox unavailable")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: /^Inbox/ }).first())
      .toBeVisible();

    // Assert: no storm, then one click means one more request.
    await expect.poll(() => calls.filter((c) => c === "acc-b").length).toBe(1);
    expect(calls.filter((c) => c === "acc-a")).toHaveLength(1);
    await page.getByRole("button", { name: "Retry" }).click();
    await expect.poll(() => calls.filter((c) => c === "acc-b").length).toBe(2);
    expect(calls.filter((c) => c === "acc-a")).toHaveLength(1);
  });

  it("keeps the phone layout inside the screen with touch targets of 44 px and one h1", async () => {
    await page.viewport(360, 780);
    const base = fakeApi([message("m1", "Quote", "inbox")]);
    const screen = await render(
      <Module api={accountsOf(base)} composeApi={fakeCompose().api} />,
    );
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();

    await expect
      .element(screen.getByRole("heading", { level: 1 }))
      .toHaveTextContent("Mail");
    const box = (el: Element) => el.getBoundingClientRect();
    const sort = await screen.getByLabelText("Sort messages").element();
    expect(box(sort).right).toBeLessThanOrEqual(360);
    const search = await screen.getByRole("searchbox").element();
    expect(box(search).height).toBeGreaterThanOrEqual(44);
    const subject = await page
      .getByRole("button", { name: "Quote", exact: true })
      .element();
    expect(box(subject).height).toBeGreaterThanOrEqual(44);
    const check = await screen
      .getByRole("checkbox", { name: /Quote/ })
      .element();
    expect(box(check.closest("label")!).width).toBeGreaterThanOrEqual(44);

    await page.getByRole("button", { name: "Quote", exact: true }).click();
    await page.getByRole("button", { name: "Reply", exact: true }).click();
    const removeButton = screen.getByRole("button", {
      name: /Remove ada@analytical.example/,
    });
    await expect.element(removeButton).toBeVisible();
    const remove = await removeButton.element();
    expect(box(remove).width).toBeGreaterThanOrEqual(44);
    expect(box(remove).height).toBeGreaterThanOrEqual(44);
  });
});

describe("Mail module on a 360 px phone", () => {
  const longName = "Jean-Baptiste de la Tour-Maubourg-Rousseau";
  const phoneApi = () =>
    fakeApi([
      message("m1", "Quote", "inbox", {
        from: [{ name: longName, email: "jb@example.test" }],
      }),
    ]);
  const noPageScroll = () =>
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      document.documentElement.clientWidth,
    );

  beforeEach(async () => {
    await page.viewport(360, 780);
  });
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it("does not scroll the page sideways because of the hidden (unread) text of a long sender", async () => {
    const screen = await render(<Module api={phoneApi()} />);
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();

    noPageScroll();
  });

  it("keeps the Move to picker of the selection bar inside the screen", async () => {
    const screen = await render(<Module api={phoneApi()} />);
    await page.getByRole("checkbox", { name: "Select message Quote" }).click();

    const move = await screen
      .getByRole("combobox", { name: "Move to" })
      .element();

    expect(move.getBoundingClientRect().right).toBeLessThanOrEqual(360);
    noPageScroll();
  });

  it("opens the mailbox and the folders from a drawer icon, so the list comes first", async () => {
    const screen = await render(<Module api={phoneApi()} />);
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    // Closed: neither the mailbox nor the folders take room on the screen.
    await expect
      .element(screen.getByText("me@example.test"))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: /^Clients/ }))
      .not.toBeInTheDocument();

    await page
      .getByRole("button", { name: /Mailboxes and folders: Inbox/ })
      .click();

    const drawer = screen.getByRole("dialog", {
      name: "Mailboxes and folders",
    });
    await expect.element(drawer).toBeVisible();
    await expect.element(drawer.getByText("me@example.test")).toBeVisible();
    await page.getByRole("button", { name: /^Clients/ }).click();

    await expect.element(drawer).not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("heading", { name: "Clients", level: 2 }))
      .toBeVisible();
  });

  it("closes the composer with Escape and gives focus back to New message", async () => {
    const compose = fakeCompose();
    const screen = await render(
      <Module api={phoneApi()} composeApi={compose.api} />,
    );
    await page.getByRole("button", { name: "New message" }).click();
    await page.getByRole("textbox", { name: "Subject" }).fill("Hello");

    await userEvent.keyboard("{Escape}");

    await expect
      .element(screen.getByRole("textbox", { name: "Subject" }))
      .not.toBeInTheDocument();
    expect(compose.drafts.at(-1)?.subject).toBe("Hello");
    await expect
      .element(screen.getByRole("button", { name: "New message" }))
      .toHaveFocus();
  });
});

describe("Mail module at 768 px", () => {
  beforeEach(async () => {
    await page.viewport(768, 900);
  });
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it("keeps list and reading pane inside the screen when a message is open", async () => {
    const screen = await render(
      <Module api={fakeApi([message("m1", "Quote", "inbox")])} />,
    );
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(768);

    await page.getByRole("button", { name: "Quote", exact: true }).click();
    await expect
      .element(screen.getByRole("region", { name: "Message detail" }))
      .toBeVisible();

    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(768);
    const detail = await screen
      .getByRole("region", { name: "Message detail" })
      .element();
    expect(detail.getBoundingClientRect().right).toBeLessThanOrEqual(768);
  });
});

describe("Mail module compose button and pane widths", () => {
  const oneMessage = () => fakeApi([message("m1", "Quote", "inbox")]);
  const composeButtons = () =>
    page.getByRole("button", { name: "New message" }).elements();
  const width = (element: Element) => element.getBoundingClientRect().width;
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it("shows one compose button on a phone, floating inside the screen", async () => {
    await page.viewport(360, 780);
    const screen = await render(
      <Module api={oneMessage()} composeApi={fakeCompose().api} />,
    );
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();

    const buttons = await composeButtons();

    expect(buttons).toHaveLength(1);
    const box = buttons[0].getBoundingClientRect();
    expect(getComputedStyle(buttons[0]).position).toBe("fixed");
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.right).toBeLessThanOrEqual(360);
    expect(box.bottom).toBeLessThanOrEqual(780);
  });

  it("starts the first message within 148 px of the screen top on a phone, under the 52 px top bar", async () => {
    await page.viewport(360, 780);
    const screen = await render(<Module api={oneMessage()} />);
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();

    const row = await screen
      .getByRole("list", { name: "Messages" })
      .getByRole("listitem")
      .first()
      .element();

    expect(row.getBoundingClientRect().top).toBeLessThanOrEqual(148);
  });

  it("shows one compose button on a computer, in the list header", async () => {
    const screen = await render(
      <Module api={oneMessage()} composeApi={fakeCompose().api} />,
    );
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();

    const buttons = await composeButtons();

    expect(buttons).toHaveLength(1);
    expect(getComputedStyle(buttons[0]).position).not.toBe("fixed");
    expect(buttons[0].getBoundingClientRect().height).toBe(40);
  });

  it("folds the folders with one icon on a computer and brings them back", async () => {
    const screen = await render(<Module api={oneMessage()} />);
    const folder = screen.getByRole("button", { name: /^Inbox/ });
    await expect.element(folder).toBeVisible();

    await page
      .getByRole("button", { name: /Mailboxes and folders: Inbox/ })
      .click();

    await expect.element(folder).not.toBeInTheDocument();
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();

    await page
      .getByRole("button", { name: /Mailboxes and folders: Inbox/ })
      .click();

    await expect.element(folder).toBeVisible();
  });

  it("keeps the folders at 288 px, the list at 340 px or more and the reading pane at 440 px or more at 1100 px", async () => {
    await page.viewport(1100, 800);
    const screen = await render(<Module api={oneMessage()} />);
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    await page.getByRole("button", { name: "Quote", exact: true }).click();
    const detail = screen.getByRole("region", { name: "Message detail" });
    await expect.element(detail).toBeVisible();

    const folders = await screen
      .getByRole("navigation", { name: "Mailboxes and folders" })
      .element();
    const list = await screen
      .getByRole("region", { name: "Messages" })
      .element();

    expect(width(folders.parentElement!)).toBe(288);
    expect(width(list)).toBeGreaterThanOrEqual(340);
    expect(width(await detail.element())).toBeGreaterThanOrEqual(440);
  });

  it.each([
    [1056, false],
    [1068, true],
  ])("shows the folders pane inline at %i px: %s", async (viewport, inline) => {
    await page.viewport(viewport, 800);
    const screen = await render(<Module api={oneMessage()} />);
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    await page.getByRole("button", { name: "Quote", exact: true }).click();
    const detail = screen.getByRole("region", { name: "Message detail" });
    await expect.element(detail).toBeVisible();
    const folders = screen.getByRole("navigation", {
      name: "Mailboxes and folders",
    });
    if (inline) await expect.element(folders).toBeVisible();
    else await expect.element(folders).not.toBeInTheDocument();
    expect(width(await detail.element())).toBeGreaterThanOrEqual(440);
  });

  it("puts the folders in a drawer and keeps list and reading pane side by side at 900 px", async () => {
    await page.viewport(900, 800);
    const screen = await render(<Module api={oneMessage()} />);
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    await page.getByRole("button", { name: "Quote", exact: true }).click();
    const detail = screen.getByRole("region", { name: "Message detail" });
    await expect.element(detail).toBeVisible();
    await expect
      .element(
        screen.getByRole("navigation", { name: "Mailboxes and folders" }),
      )
      .not.toBeInTheDocument();
    const list = await screen
      .getByRole("region", { name: "Messages" })
      .element();
    expect(width(list)).toBeGreaterThanOrEqual(340);
    expect(width(await detail.element())).toBeGreaterThanOrEqual(440);

    await page
      .getByRole("button", { name: /Mailboxes and folders: Inbox/ })
      .click();

    await expect
      .element(screen.getByRole("dialog", { name: "Mailboxes and folders" }))
      .toBeVisible();
  });
});

describe("Mail counters", () => {
  it("says 1 message, 1 unread in the singular", async () => {
    const screen = await render(
      <Module api={fakeApi([message("m1", "Quote", "inbox")])} />,
    );

    await expect.element(screen.getByText("1 message, 1 unread")).toBeVisible();
  });
});

describe.each([360, 390, 430])("Mail undo at %i px, in French", (width) => {
  beforeEach(async () => {
    await page.viewport(width, 780);
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
    await page.viewport(1280, 800);
  });

  const setup = async () => {
    const api = fakeApi([message("m1", "Quote", "inbox")]);
    const screen = await render(<Module api={api} i18n={i18nProvider} />);
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    return screen;
  };
  const undoButton = () => page.getByRole("button", { name: "Annuler" });
  const inboxHasQuote = async (
    screen: Awaited<ReturnType<typeof setup>>,
    unread = 1,
  ) => {
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    // The folder count is back to its value.
    await expect
      .element(screen.getByText(`1 message, ${unread} non lu`))
      .toBeVisible();
  };
  const expectBigUndo = async () => {
    await expect.element(undoButton()).toBeVisible();
    const box = (await undoButton().element()).getBoundingClientRect();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  };

  it.each([
    ["Archiver", "archivé"],
    ["Pourriel", "déplacé"],
    ["Supprimer", "supprimé"],
  ])(
    "list: %s shows an Annuler toast and Annuler brings the message back",
    async (label, text) => {
      const screen = await setup();
      await page.getByRole("checkbox", { name: /Quote/ }).click();
      await page.getByRole("button", { name: label, exact: true }).click();

      await expect.element(screen.getByText(new RegExp(text))).toBeVisible();
      await expectBigUndo();
      await expect
        .element(screen.getByText("Preview of Quote"))
        .not.toBeInTheDocument();

      await undoButton().click();
      await inboxHasQuote(screen);
    },
  );

  it("list: moving to a folder shows the toast and Annuler puts the message back", async () => {
    const screen = await setup();
    await page.getByRole("checkbox", { name: /Quote/ }).click();
    await page
      .getByRole("combobox", { name: "Déplacer vers" })
      .selectOptions("clients");

    await expect.element(screen.getByText(/déplacé/)).toBeVisible();
    await undoButton().click();
    await inboxHasQuote(screen);
  });

  it.each([
    ["Archiver", "archivé"],
    ["Pourriel", "déplacé"],
    ["Supprimer", "supprimé"],
  ])(
    "reader: %s shows an Annuler toast and Annuler brings the message back",
    async (label, text) => {
      const screen = await setup();
      await page.getByRole("button", { name: "Quote", exact: true }).click();
      await page.getByRole("button", { name: label, exact: true }).click();

      await expect.element(screen.getByText(new RegExp(text))).toBeVisible();
      await expectBigUndo();
      await undoButton().click();
      // Opening the message read it.
      await inboxHasQuote(screen, 0);
    },
  );

  it("deleting for good from the Trash is held back until the toast expires, and Annuler cancels it", async () => {
    const api = fakeApi([message("m1", "Quote", "trash")]);
    const screen = await render(<Module api={api} i18n={i18nProvider} />);
    await page.getByRole("button", { name: /^Boîtes et dossiers/ }).click();
    await page.getByRole("button", { name: /^Corbeille/ }).click();
    await page.getByRole("checkbox", { name: /Quote/ }).click();
    await page
      .getByRole("button", { name: "Supprimer définitivement" })
      .click();
    await expect.element(screen.getByText(/définitivement/)).toBeVisible();

    await undoButton().click();
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
  });

  it("shows an error toast when Annuler cannot put the message back", async () => {
    const api = fakeApi([message("m1", "Quote", "inbox")]);
    const act = api.act;
    api.act = vi.fn(async (acc, req) =>
      req.action === "move"
        ? { updated: [], failed: [{ id: "m1", type: "x", message: "no" }] }
        : act(acc, req),
    );
    const screen = await render(<Module api={api} i18n={i18nProvider} />);
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    await page.getByRole("checkbox", { name: /Quote/ }).click();
    await page.getByRole("button", { name: "Archiver", exact: true }).click();
    await undoButton().click();

    await expect
      .element(
        screen.getByText(
          "Impossible d’annuler : le message n’a pas pu être remis dans son dossier",
        ),
      )
      .toBeVisible();
  });

  it("shows an error toast when Annuler is rejected by the server", async () => {
    const api = fakeApi([message("m1", "Quote", "inbox")]);
    const act = api.act;
    api.act = vi.fn(async (acc, req) => {
      if (req.action === "move") throw new Error("offline");
      return act(acc, req);
    });
    const screen = await render(<Module api={api} i18n={i18nProvider} />);
    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
    await page.getByRole("checkbox", { name: /Quote/ }).click();
    await page.getByRole("button", { name: "Archiver", exact: true }).click();
    await undoButton().click();

    await expect
      .element(
        screen.getByText(
          "Impossible d’annuler : le message n’a pas pu être remis dans son dossier",
        ),
      )
      .toBeVisible();
  });

  it("brings the message back with an error toast when the held-back permanent delete fails", async () => {
    const api = fakeApi([message("m1", "Quote", "trash")]);
    api.act = vi.fn(async () => ({
      updated: [],
      failed: [{ id: "m1", type: "x", message: "no" }],
    }));
    const screen = await render(<Module api={api} i18n={i18nProvider} />);
    await page.getByRole("button", { name: /^Boîtes et dossiers/ }).click();
    await page.getByRole("button", { name: /^Corbeille/ }).click();
    await page.getByRole("checkbox", { name: /Quote/ }).click();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await page
        .getByRole("button", { name: "Supprimer définitivement" })
        .click();
      await expect
        .element(screen.getByText("Preview of Quote"))
        .not.toBeInTheDocument();
      await vi.advanceTimersByTimeAsync(6000);
      // Timers stay faked until the answer has settled: queries schedule theirs.
      await vi.waitFor(async () => {
        await vi.advanceTimersByTimeAsync(50);
        expect(document.body.textContent).toContain("La suppression a échoué");
      });
    } finally {
      vi.useRealTimers();
    }

    await expect.element(screen.getByText("Preview of Quote")).toBeVisible();
  });

  it("refreshes the open folder and shows mail that arrived since", async () => {
    const base = fakeApi([message("m1", "Quote", "inbox")]);
    let calls = 0;
    const api: MailApi = {
      ...base,
      listMessages: async (acc, q) => {
        calls += 1;
        const page = await base.listMessages(acc, q);
        return calls > 1
          ? {
              ...page,
              total: 2,
              items: [...page.items, message("m2", "Fresh news", "inbox")],
            }
          : page;
      },
    };
    await render(<Module api={api} />);
    await expect.element(page.getByText("Quote").first()).toBeVisible();
    await page.getByRole("button", { name: "Refresh the mailbox" }).click();
    await expect.element(page.getByText("Fresh news").first()).toBeVisible();
  });
});

describe("Mail module pane resizing", () => {
  const width = (element: Element) => element.getBoundingClientRect().width;
  const Harness = ({ api }: { api: MailApi }) => {
    const [mount, setMount] = useState(0);
    return (
      <StoryWrapper data={{}}>
        <button onClick={() => setMount(mount + 1)}>remount mail</button>
        <MailModule key={mount} api={api} readerApi={fakeReader()} />
      </StoryWrapper>
    );
  };
  const open = async (viewportWidth = 1600) => {
    await page.viewport(viewportWidth, 900);
    const screen = await render(
      <Harness api={fakeApi([message("m1", "Quote", "inbox")])} />,
    );
    await page.getByRole("button", { name: "Quote", exact: true }).click();
    const detail = screen.getByRole("region", { name: "Message detail" });
    await expect.element(detail).toBeVisible();
    const foldersEdge = screen.getByRole("separator", {
      name: "Resize the Folders pane",
    });
    const listEdge = screen.getByRole("separator", {
      name: "Resize the Messages pane",
    });
    const foldersBox = async () =>
      (
        await screen
          .getByRole("navigation", { name: "Mailboxes and folders" })
          .element()
      ).parentElement!;
    const list = async () =>
      screen.getByRole("region", { name: "Messages" }).element();
    return { screen, detail, foldersEdge, listEdge, foldersBox, list };
  };
  const focusAndPress = async (
    edge: { element: () => Element },
    keys: string,
  ) => {
    (edge.element() as HTMLElement).focus();
    await userEvent.keyboard(keys);
  };
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it("widens and narrows the folders pane with the arrow keys, from its real width", async () => {
    const { foldersEdge, foldersBox } = await open();
    await expect.element(foldersEdge).toBeInTheDocument();
    expect(width(await foldersBox())).toBe(288);
    expect(foldersEdge.element().getAttribute("aria-valuenow")).toBe("288");

    await focusAndPress(foldersEdge, "{ArrowRight}{ArrowRight}");
    await expect.poll(async () => width(await foldersBox())).toBe(320);
    expect(foldersEdge.element().getAttribute("aria-valuenow")).toBe("320");

    await focusAndPress(foldersEdge, "{ArrowLeft}");
    await expect.poll(async () => width(await foldersBox())).toBe(304);
  });

  it("stops the folders pane at 200 px", async () => {
    const { foldersEdge, foldersBox } = await open();
    await focusAndPress(foldersEdge, "{ArrowLeft}".repeat(10));
    await expect.poll(async () => width(await foldersBox())).toBe(200);
  });

  it("resizes the list pane by drag without jumping and keeps it at 340 px or more", async () => {
    const { listEdge, list, detail } = await open();
    await expect.element(listEdge).toBeInTheDocument();
    const before = width(await list());
    expect(Number(listEdge.element().getAttribute("aria-valuenow"))).toBe(
      Math.round(before),
    );

    await focusAndPress(listEdge, "{ArrowRight}{ArrowRight}");
    await expect
      .poll(async () => width(await list()))
      .toBe(Math.round(before) + 32);
    expect(width(await detail.element())).toBeGreaterThanOrEqual(440);

    await focusAndPress(listEdge, "{ArrowLeft}".repeat(100));
    await expect.poll(async () => width(await list())).toBe(340);
  });

  it("widens the folders pane when its edge is dragged to the right", async () => {
    const { screen, foldersEdge, foldersBox } = await open();
    await expect.element(foldersEdge).toBeInTheDocument();

    await userEvent.dragAndDrop(
      foldersEdge,
      screen.getByRole("region", { name: "Message detail" }),
    );

    await expect
      .poll(async () => width(await foldersBox()))
      .toBeGreaterThan(288);
  });

  it("never lets the list pane squeeze the reading pane under 440 px", async () => {
    const { listEdge, detail } = await open(1300);
    await focusAndPress(listEdge, "{ArrowRight}".repeat(100));
    await expect
      .poll(async () => width(await detail.element()))
      .toBeGreaterThanOrEqual(440);
  });

  it("never lets the folders pane squeeze the list under 340 px or the reading pane under 440 px", async () => {
    const { foldersEdge, list, detail } = await open(1200);
    await focusAndPress(foldersEdge, "{ArrowRight}".repeat(40));
    await expect
      .poll(async () => width(await detail.element()))
      .toBeGreaterThanOrEqual(440);
    expect(width(await list())).toBeGreaterThanOrEqual(340);
  });

  it("keeps the widths after a remount and restores the defaults on double click", async () => {
    const { screen, foldersEdge, foldersBox, listEdge, list } = await open();
    const listBefore = Math.round(width(await list()));
    await focusAndPress(foldersEdge, "{ArrowRight}{ArrowRight}");
    await focusAndPress(listEdge, "{ArrowRight}");
    await expect.poll(async () => width(await foldersBox())).toBe(320);

    await userEvent.click(screen.getByRole("button", { name: "remount mail" }));
    await page.getByRole("button", { name: "Quote", exact: true }).click();
    await expect.poll(async () => width(await foldersBox())).toBe(320);

    await userEvent.dblClick(foldersEdge);
    await expect.poll(async () => width(await foldersBox())).toBe(288);
    await userEvent.dblClick(listEdge);
    await expect
      .poll(async () => Math.abs(width(await list()) - listBefore))
      .toBeLessThan(40);
  });
});
