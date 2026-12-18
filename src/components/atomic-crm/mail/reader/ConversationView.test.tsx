import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { afterEach, vi } from "vitest";
import type { ReactNode } from "react";
import { StoryWrapper } from "@/test/StoryWrapper";
import { ConversationView } from "./ConversationView";
import type { MessageContent, ReaderApi, ThreadItem } from "./readerApi";

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });

afterEach(() => vi.unstubAllGlobals());

const item = (
  id: string,
  from: { name: string | null; email: string },
  receivedAt: string,
): ThreadItem => ({
  id,
  from: [from],
  subject: "Quote",
  preview: `Preview of ${id}`,
  receivedAt,
  keywords: {},
  hasAttachment: false,
});

const items = [
  item("m1", { name: "Zoe", email: "zoe@acme.test" }, "2026-11-19T10:00:00Z"),
  item("m2", { name: "Me", email: "me@us.test" }, "2026-11-20T09:00:00Z"),
  item("m3", { name: "Zoe", email: "zoe@acme.test" }, "2026-11-20T11:00:00Z"),
];

const quotedDoc =
  "<!doctype html><html><head></head><body><p>New text</p><blockquote>Old history</blockquote></body></html>";

const api: ReaderApi = {
  getContent: async (_a: string, id: string): Promise<MessageContent> => ({
    id,
    threadId: "t1",
    subject: "Quote",
    from: [],
    to: [],
    cc: [],
    replyTo: [],
    receivedAt: null,
    document: quotedDoc,
    text: "",
    remoteImages: 0,
    imagesShown: false,
    attachments: [],
  }),
  getThread: async () => ({ threadId: "t1", items }),
  getAppointments: async () => ({
    messageId: "m1",
    candidates: [],
    outcome: null,
  }),
  setOutcome: async () => {},
  clearOutcome: async () => {},
};

const show = async (reply?: { messageId: string; node: ReactNode }) => {
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).includes("/identities")
      ? Promise.resolve(
          json({ identities: [{ id: "i1", email: "me@us.test", name: "Me" }] }),
        )
      : realFetch(input, init),
  );
  await page.viewport(900, 900);
  await render(
    <StoryWrapper data={{ contacts: [], deals: [], companies: [] }}>
      <ConversationView accountId="acc" items={items} api={api} reply={reply} />
    </StoryWrapper>,
  );
};

describe("conversation view", () => {
  it("puts messages from our identities on the right and the others on the left", async () => {
    await show();

    await expect
      .poll(() =>
        [...document.querySelectorAll("[data-side]")].map((li) =>
          li.getAttribute("data-side"),
        ),
      )
      .toEqual(["left", "right", "left"]);
  });

  it("draws one separator per day, oldest first, in a log", async () => {
    await show();

    await expect.element(page.getByRole("log")).toBeVisible();
    expect(
      document.querySelectorAll(
        "[role='log'] time[datetime], [role='log'] p > time",
      ),
    ).toHaveLength(2);
  });

  it("folds the quoted history and unfolds it on demand", async () => {
    await show();
    const toggle = page.getByRole("button", { name: "Show quoted history" });

    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();

    await expect
      .element(page.getByRole("button", { name: "Hide quoted history" }))
      .toHaveAttribute("aria-expanded", "true");
  });

  it("reaches the message actions by tabbing through the bubbles", async () => {
    await show();
    const task = page.getByRole("button", {
      name: "Create an event from the mail",
    });
    await expect.element(task).toBeEnabled();

    for (let i = 0; i < 12 && document.activeElement !== task.element(); i++)
      await userEvent.tab();

    await expect.element(task).toHaveFocus();
  });

  it("pins the reply area below the conversation, in view while the log scrolls", async () => {
    await show({
      messageId: "m3",
      node: <textarea aria-label="Reply text" />,
    });

    const field = page.getByRole("textbox", { name: "Reply text" });
    await expect.element(field).toBeVisible();
    const dock = field.element().closest("[data-reply-dock]") as HTMLElement;
    expect(getComputedStyle(dock).position).toBe("sticky");
    const log = document.querySelector("[role='log']")!;
    expect(
      log.compareDocumentPosition(dock) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(log.contains(dock)).toBe(false);
  });
});
