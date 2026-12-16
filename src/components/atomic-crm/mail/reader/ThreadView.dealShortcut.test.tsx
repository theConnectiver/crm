import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { afterEach, vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import { ThreadView } from "./ThreadView";
import type { MessageContent, ReaderApi } from "./readerApi";

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });

const stubStages = () => {
  const realFetch = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.includes("/api/meta/pipelines"))
        return Promise.resolve(json([{ id: 1, key: "sales" }]));
      if (url.includes("/api/meta/stages"))
        return Promise.resolve(
          json([
            {
              id: 1,
              pipeline_id: 1,
              key: "qualification",
              label: "Qualification",
              position: 0,
            },
          ]),
        );
      return realFetch(input, init);
    },
  );
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const content = (id: string, subject: string): MessageContent => ({
  id,
  threadId: "t1",
  subject,
  from: [{ name: "Zoe Martin", email: "zoe@acme.test" }],
  to: [],
  cc: [],
  replyTo: [],
  receivedAt: "2026-11-20T10:00:00Z",
  document: "",
  text: "",
  remoteImages: 0,
  imagesShown: false,
  attachments: [],
});

const subjects: Record<string, string> = {
  m1: "First topic",
  m2: "Second topic",
};

const api: ReaderApi = {
  getContent: async (_account: string, id: string) =>
    content(id, subjects[id]!),
  getThread: async () => ({
    threadId: "t1",
    items: ["m1", "m2"].map((id) => ({
      id,
      subject: subjects[id]!,
      from: [{ name: "Zoe Martin", email: "zoe@acme.test" }],
      preview: `Preview of ${id}`,
      keywords: {},
      hasAttachment: false,
      receivedAt: "2026-11-20T10:00:00Z",
    })),
  }),
  getAppointments: async () => ({
    messageId: "m1",
    candidates: [],
    outcome: null,
  }),
  setOutcome: async () => {},
  clearOutcome: async () => {},
};

describe("Deal shortcut in a thread", () => {
  it("opens exactly one dialog, bound to the last open message, when two messages are expanded", async () => {
    // Arrange
    stubStages();
    await page.viewport(900, 900);
    await render(
      <StoryWrapper data={{ contacts: [], deals: [], companies: [] }}>
        <ThreadView accountId="acc" threadId="t1" openId="m1" api={api} />
      </StoryWrapper>,
    );
    const first = page.getByRole("button", { name: /Preview of m2/ });
    await first.click();
    await expect
      .element(page.getByRole("button", { name: /Preview of m2/ }))
      .toHaveAttribute("aria-expanded", "true");
    const icons = page.getByRole("button", {
      name: "Create a deal from this mail",
    });
    await expect.element(icons.nth(0)).toBeEnabled();
    await expect.element(icons.nth(1)).toBeEnabled();

    // Act
    await userEvent.keyboard("d");

    // Assert
    await expect
      .element(page.getByRole("dialog", { name: "Create deal" }))
      .toBeVisible();
    expect(document.querySelectorAll("[role='dialog']")).toHaveLength(1);
    await expect
      .element(
        page
          .getByRole("dialog", { name: "Create deal" })
          .getByRole("textbox", { name: "Name" }),
      )
      .toHaveValue("Second topic");
  });
});
