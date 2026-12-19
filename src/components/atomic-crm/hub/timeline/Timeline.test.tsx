import { RecordContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import type { MessageContent, ReaderApi } from "../../mail/reader/readerApi";
import { LastExchange } from "./LastExchange";
import { useHubSend } from "../composer/useHubSend";
import type { HubSendApi } from "../composer/hubSendApi";
import { Timeline } from "./Timeline";
import type {
  MailItem,
  TimelineApi,
  TimelineItem,
  TimelinePage,
} from "./timelineApi";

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

/** Local time, `daysAgo` days back, at 14:02 (kept clear of midnight). */
const at = (daysAgo: number, hour = 14, minute = 2) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
};

const mail = (id: string, over: Partial<MailItem> = {}): MailItem => ({
  id,
  kind: "mail",
  ts: at(0),
  threadId: "t1",
  direction: "in",
  mailboxRole: "inbox",
  subject: "Quote",
  hasAttachment: false,
  senderVerified: true,
  ...over,
});

const apiOf = (first: TimelinePage, second?: TimelinePage) => {
  const cursors: (string | null)[] = [];
  const api = {
    async getPage(_id: unknown, { cursor }: { cursor: string | null }) {
      cursors.push(cursor);
      return cursor === null
        ? first
        : (second ?? { items: [], nextCursor: null });
    },
  } as unknown as TimelineApi;
  return { api, cursors };
};

const readerOf = (
  texts: Record<string, string>,
  extra: Partial<MessageContent> = {},
): ReaderApi =>
  ({
    async getContent(_account: string, id: string): Promise<MessageContent> {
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
        text: texts[id] ?? "",
        remoteImages: 0,
        imagesShown: false,
        attachments: [],
        ...extra,
      };
    },
    async getThread() {
      throw new Error("unused");
    },
  }) as unknown as ReaderApi;

const renderTimeline = (api: TimelineApi, reader: ReaderApi = readerOf({})) =>
  render(
    <StoryWrapper data={{ contacts: [contact] }}>
      <RecordContextProvider value={contact}>
        <Timeline api={api} reader={reader} />
      </RecordContextProvider>
    </StoryWrapper>,
  );

/** A stand-in for the composer: one button that sends "Pending text". */
const SendButton = ({ api }: { api: HubSendApi }) => {
  const { send } = useHubSend(1, api);
  return (
    <button
      type="button"
      onClick={() =>
        send(
          {
            identityId: "id1",
            addressId: "ada@example.test",
            html: "Pending text",
            subject: "Quote",
            attachments: [],
            text: "Pending text",
          },
          Promise.resolve(undefined),
        )
      }
    >
      send now
    </button>
  );
};

const labels = (container: Element) =>
  Array.from(container.querySelectorAll("article")).map((a) =>
    a.getAttribute("aria-label"),
  );

describe("the hub timeline", () => {
  it("is a polite log whose bubbles read oldest first, labelled by direction", async () => {
    const { api } = apiOf({
      items: [
        mail("m3", { ts: at(0) }),
        mail("m2", { ts: at(1), direction: "out", mailboxRole: "sent" }),
        mail("m1", { ts: at(2) }),
      ],
      nextCursor: null,
    });
    const screen = await renderTimeline(api);

    const log = screen.getByRole("log");
    await expect.element(log).toHaveAttribute("aria-live", "polite");
    await expect.poll(() => labels(screen.container).length).toBe(3);
    const [first, second, third] = labels(screen.container);
    expect(first).toMatch(/^Received from Ada, /);
    expect(second).toMatch(/^Sent to Ada, /);
    expect(third).toMatch(/^Received from Ada, /);
    // Sent bubbles sit on the right, received ones on the left.
    const boxes = Array.from(screen.container.querySelectorAll("article")).map(
      (a) => a.getBoundingClientRect(),
    );
    expect(boxes[1].left).toBeGreaterThan(boxes[0].left);
  });

  it("separates days and shows the subject only when it changes", async () => {
    const { api } = apiOf({
      items: [
        mail("m3", { ts: at(0), subject: "Invoice" }),
        mail("m2", { ts: at(1, 15), subject: "Re: Quote" }),
        mail("m1", { ts: at(1, 9), subject: "Quote" }),
      ],
      nextCursor: null,
    });
    const screen = await renderTimeline(api);

    await expect
      .element(screen.getByRole("separator", { name: "Yesterday" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("separator", { name: "Today" }))
      .toBeVisible();
    await expect
      .poll(() =>
        Array.from(screen.container.querySelectorAll("h2")).map(
          (h) => h.textContent,
        ),
      )
      .toEqual(["Quote", "Invoice"]);
  });

  it("shows the new part as text and keeps the quoted history behind one icon", async () => {
    const { api } = apiOf({ items: [mail("m1")], nextCursor: null });
    const reader = readerOf({
      m1: "Thanks, agreed.\n\nOn Mon, Dec 5, 2026 at 10:00 AM Ada wrote:\n> The quote",
    });
    const screen = await renderTimeline(api, reader);

    await expect.element(screen.getByText("Thanks, agreed.")).toBeVisible();
    expect(screen.getByText("The quote").query()).toBeNull();
    await screen.getByRole("button", { name: "Show history" }).click();
    await expect.element(screen.getByText(/> The quote/)).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Hide history" }))
      .toHaveAttribute("aria-expanded", "true");
  });

  it("never injects message HTML: a markup text part shows no text", async () => {
    const { api } = apiOf({ items: [mail("m1")], nextCursor: null });
    const reader = readerOf({ m1: "<div><script>alert(1)</script>Hi</div>" });
    const screen = await renderTimeline(api, reader);

    await expect.element(screen.getByRole("article")).toBeVisible();
    await expect
      .poll(() => screen.container.querySelector("script"))
      .toBeNull();
    expect(screen.container.textContent).not.toContain("alert(1)");
  });

  it("opens the original only on request, in a frame with no script and no same-origin right", async () => {
    const { api } = apiOf({ items: [mail("m1")], nextCursor: null });
    const screen = await renderTimeline(api, readerOf({ m1: "Hello" }));

    await expect.element(screen.getByText("Hello")).toBeVisible();
    expect(screen.container.querySelector("iframe")).toBeNull();
    await screen.getByRole("button", { name: "View original" }).click();
    const frame = screen.container.querySelector("iframe") as HTMLIFrameElement;
    expect(frame.getAttribute("sandbox")).toBe(
      "allow-same-origin allow-popups allow-popups-to-escape-sandbox",
    );
    expect(frame.getAttribute("src")).toBe(
      "/api/mail/accounts/acc1/messages/m1/render?images=false",
    );
  });

  it("lists attachments as download chips", async () => {
    const { api } = apiOf({
      items: [mail("m1", { hasAttachment: true })],
      nextCursor: null,
    });
    const reader = readerOf(
      { m1: "See attached" },
      {
        attachments: [
          {
            blobId: "b1",
            name: "quote.pdf",
            type: "application/pdf",
            size: 10,
            inline: false,
          },
          {
            blobId: "b2",
            name: "logo.png",
            type: "image/png",
            size: 1,
            inline: true,
          },
        ],
      },
    );
    const screen = await renderTimeline(api, reader);

    const chip = screen.getByRole("link", { name: "Download quote.pdf" });
    await expect.element(chip).toBeVisible();
    await expect
      .element(chip)
      .toHaveAttribute("href", expect.stringContaining("/blobs/b1"));
    expect(
      screen.getByRole("link", { name: "Download logo.png" }).query(),
    ).toBeNull();
  });

  it("shows skeleton bubbles while the first page loads", async () => {
    const never = {
      getPage: () => new Promise<TimelinePage>(() => {}),
    } as unknown as TimelineApi;
    const screen = await renderTimeline(never);

    await expect
      .poll(
        () =>
          screen.container.querySelectorAll('[data-slot="skeleton"]').length,
      )
      .toBe(3);
    await expect
      .element(screen.getByRole("log"))
      .toHaveAttribute("aria-busy", "true");
  });

  it("shows an error state with a retry that loads the thread again", async () => {
    let failing = true;
    const api = {
      async getPage() {
        if (failing) throw new Error("boom");
        return { items: [mail("m1")], nextCursor: null };
      },
    } as unknown as TimelineApi;
    const screen = await renderTimeline(api);

    await expect.element(screen.getByRole("alert")).toBeVisible();
    failing = false;
    await screen.getByRole("button", { name: /réessayer|try again/i }).click();
    await expect.poll(() => labels(screen.container).length).toBe(1);
  });

  it("says there is no exchange yet", async () => {
    const { api } = apiOf({ items: [], nextCursor: null });
    const screen = await renderTimeline(api);

    await expect
      .element(screen.getByText("No exchange with Ada"))
      .toBeVisible();
  });

  it("loads the older page by keyset and places it above", async () => {
    const { api, cursors } = apiOf(
      { items: [mail("m2", { ts: at(0) })], nextCursor: "c2" },
      { items: [mail("m1", { ts: at(3) })], nextCursor: null },
    );
    const reader = readerOf({ m1: "First message", m2: "Second message" });
    const screen = await renderTimeline(api, reader);

    await expect.poll(() => cursors).toEqual([null, "c2"]);
    await expect.poll(() => labels(screen.container).length).toBe(2);
    const text = Array.from(screen.container.querySelectorAll("article")).map(
      (a) => a.textContent ?? "",
    );
    await expect.poll(() => text[0] + text[1]).toBeTruthy();
    await expect.element(screen.getByText("First message")).toBeVisible();
    const first = screen
      .getByText("First message")
      .element()
      .getBoundingClientRect();
    const second = screen
      .getByText("Second message")
      .element()
      .getBoundingClientRect();
    expect(first.top).toBeLessThan(second.top);
  });

  it("ignores an item of a kind that has no card yet", async () => {
    const task = {
      id: "7",
      kind: "reminder",
      ts: at(0),
      text: "Call",
    } as unknown as TimelineItem;
    const { api } = apiOf({ items: [task, mail("m1")], nextCursor: null });
    const screen = await renderTimeline(api);

    await expect.poll(() => labels(screen.container).length).toBe(1);
    expect(screen.container.textContent).not.toContain("Call");
  });
});

describe("the messages just sent from the composer", () => {
  const renderWithSender = (api: TimelineApi, send: HubSendApi["send"]) =>
    render(
      <StoryWrapper data={{ contacts: [contact] }}>
        <RecordContextProvider value={contact}>
          <SendButton
            api={{ composeContext: async () => unusedContext, send }}
          />
          <Timeline api={api} reader={readerOf({})} />
        </RecordContextProvider>
      </StoryWrapper>,
    );
  const unusedContext = { addresses: [], subject: "", replyToEmailId: null };

  it("draws a pending outgoing bubble at the end of the thread, even before any mail exists", async () => {
    const { api } = apiOf({ items: [], nextCursor: null });
    const screen = await renderWithSender(api, () => new Promise(() => {}));

    await screen.getByRole("button", { name: "send now" }).click();

    const bubble = screen
      .getByRole("listitem")
      .filter({ hasText: "Pending text" });
    await expect.element(bubble).toBeVisible();
    await expect.element(bubble).toHaveAttribute("data-status", "sending");
    await expect
      .element(screen.getByText("No exchange with Ada"))
      .not.toBeInTheDocument();
  });

  it("hides the bubble once the timeline holds the mail with the same id", async () => {
    const { api } = apiOf({
      items: [mail("m9", { direction: "out", mailboxRole: "sent" })],
      nextCursor: null,
    });
    const screen = await renderWithSender(api, async () => ({
      emailId: "m9",
      replayed: false,
    }));
    await expect.poll(() => labels(screen.container).length).toBe(1);

    await screen.getByRole("button", { name: "send now" }).click();

    await expect
      .element(screen.getByRole("listitem").filter({ hasText: "Pending text" }))
      .not.toBeInTheDocument();
  });
});

describe("the presence line", () => {
  const renderPresence = (api: TimelineApi) =>
    render(
      <StoryWrapper data={{ contacts: [contact] }}>
        <RecordContextProvider value={contact}>
          <LastExchange api={api} />
        </RecordContextProvider>
      </StoryWrapper>,
    );

  it("reads the age of the newest mail", async () => {
    const { api } = apiOf({
      items: [mail("m1", { ts: Date.now() - 2 * 3_600_000 - 60_000 })],
      nextCursor: null,
    });
    const screen = await renderPresence(api);

    await expect
      .element(screen.getByText("Last exchange 2 h ago"))
      .toBeVisible();
  });

  it("shows nothing when the contact has no mail", async () => {
    const { api, cursors } = apiOf({ items: [], nextCursor: null });
    const screen = await renderPresence(api);

    await expect.poll(() => cursors.length).toBe(1);
    expect(
      screen.container.querySelector('[data-slot="hub-presence"]'),
    ).toBeNull();
  });
});
