import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nContextProvider } from "ra-core";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import type { Db } from "../../providers/fakerest/dataGenerator/types";
import { testI18nProvider } from "../../providers/commons/i18nProvider";
import { FRAME_SANDBOX, MessageReader } from "./MessageReader";
import { ThreadView } from "./ThreadView";
import type { MessageContent, ReaderApi } from "./readerApi";

const base: MessageContent = {
  id: "m1",
  threadId: "t1",
  subject: "Quote",
  from: [{ name: "Zoe", email: "zoe@example.test" }],
  to: [{ name: null, email: "a@example.test" }],
  cc: [],
  replyTo: [],
  receivedAt: "2026-11-20T10:00:00Z",
  document: "<!doctype html><body><p>blocked</p></body>",
  text: "",
  remoteImages: 2,
  imagesShown: false,
  attachments: [
    {
      blobId: "b1",
      name: "quote.pdf",
      type: "application/pdf",
      size: 2048,
      inline: false,
    },
    {
      blobId: "b2",
      name: "logo.png",
      type: "image/png",
      size: 10,
      inline: true,
    },
  ],
};

/** An API that answers like the server: blocked unless the call asks for the images. */
function fakeApi(over: Partial<MessageContent> = {}) {
  const calls: { id: string; showImages: boolean }[] = [];
  const api = {
    async getContent(_a: string, id: string, o: { showImages?: boolean } = {}) {
      calls.push({ id, showImages: o.showImages === true });
      return o.showImages
        ? { ...base, ...over, id, document: "<p>shown</p>", imagesShown: true }
        : { ...base, ...over, id };
    },
    async getThread(_a: string, threadId: string) {
      return {
        threadId,
        items: ["m1", "m2"].map((id) => ({
          id,
          from: [
            { name: id === "m1" ? "Zoe" : "Adam", email: `${id}@example.test` },
          ],
          subject: "Quote",
          preview: `preview ${id}`,
          receivedAt: `2026-11-2${id === "m1" ? 0 : 1}T10:00:00Z`,
          keywords: {},
          hasAttachment: false,
        })),
      };
    },
  } as unknown as ReaderApi;
  return { api, calls };
}

const wrap = (ui: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>
      <I18nContextProvider value={testI18nProvider}>{ui}</I18nContextProvider>
    </MemoryRouter>
  </QueryClientProvider>
);

describe("message reader", () => {
  it("shows the message in an opaque-origin frame", async () => {
    const { api } = fakeApi();
    const screen = await render(
      wrap(<MessageReader accountId="acc-a" messageId="m1" api={api} />),
    );
    const frame = screen.getByTitle("Message content");
    await expect.element(frame).toBeVisible();

    const el = (await frame.element()) as HTMLIFrameElement;
    const tokens = el.sandbox.value.split(" ");
    // Script only runs the server's nonce-bound height reporter; the frame
    // must stay an opaque origin, never same-origin with the app.
    expect(tokens).toContain("allow-scripts");
    expect(tokens).not.toContain("allow-same-origin");
  });

  it("loads the body from the render route of this message, with its own CSP, not from srcdoc", async () => {
    const { api } = fakeApi();
    const screen = await render(
      wrap(<MessageReader accountId="acc/a" messageId="m1" api={api} />),
    );
    const frame = screen.getByTitle("Message content");
    await expect.element(frame).toBeVisible();
    const el = (await frame.element()) as HTMLIFrameElement;
    expect(el.getAttribute("src")).toBe(
      "/api/mail/accounts/acc%2Fa/messages/m1/render?images=false",
    );
    expect(el.hasAttribute("srcdoc")).toBe(false);
  });

  it("sizes the message frame to its content instead of capping it at 60vh", async () => {
    const { api } = fakeApi();
    const screen = await render(
      wrap(<MessageReader accountId="acc-a" messageId="m1" api={api} />),
    );
    const frame = screen.getByTitle("Message content");
    await expect.element(frame).toBeVisible();
    const el = (await frame.element()) as HTMLIFrameElement;
    expect(el.getAttribute("sandbox")).toContain("allow-scripts");
    expect(el.getAttribute("sandbox")).not.toContain("allow-same-origin");
    expect(el.className).not.toContain("60vh");
    expect(el.style.height).toMatch(/^\d+px$/);
  });

  it("runs no script of a hostile document under the render CSP in a frame with the reader's sandbox", async () => {
    const received: unknown[] = [];
    const listen = (e: MessageEvent) => received.push(e.data);
    window.addEventListener("message", listen);
    const hostile =
      "<!doctype html><head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'nonce-abc123'\"></head><body><script>parent.postMessage('executed','*')</script><img src=x onerror=\"parent.postMessage('onerror','*')\"><svg onload=\"parent.postMessage('svg','*')\"></svg></body>";
    await render(
      <iframe title="hostile" sandbox={FRAME_SANDBOX} srcDoc={hostile} />,
    );
    await expect.element(page.getByTitle("hostile")).toBeVisible();
    // Give a script the chance it should never have.
    await new Promise((r) => setTimeout(r, 300));
    window.removeEventListener("message", listen);

    expect(received).toEqual([]);
  });

  it("says that remote images are blocked and loads them only after the button, for this message", async () => {
    const { api, calls } = fakeApi();
    const Both = () => {
      const [id, setId] = useState("m1");
      return (
        <>
          <button onClick={() => setId("m2")}>next</button>
          <MessageReader key={id} accountId="acc-a" messageId={id} api={api} />
        </>
      );
    };
    const screen = await render(wrap(<Both />));
    await expect
      .element(screen.getByText(/2 remote images blocked\./))
      .toBeVisible();
    expect(calls).toEqual([{ id: "m1", showImages: false }]);

    await page.getByRole("button", { name: "Show images" }).click();
    await expect
      .poll(async () =>
        (
          (await screen
            .getByTitle("Message content")
            .element()) as HTMLIFrameElement
        ).getAttribute("src"),
      )
      .toBe("/api/mail/accounts/acc-a/messages/m1/render?images=true");
    expect(calls.at(-1)).toEqual({ id: "m1", showImages: true });
    await expect
      .element(page.getByRole("button", { name: "Show images" }))
      .not.toBeInTheDocument();

    // The next message starts blocked again.
    await page.getByRole("button", { name: "next" }).click();
    await expect
      .element(page.getByRole("button", { name: "Show images" }))
      .toBeVisible();
    expect(calls.at(-1)).toEqual({ id: "m2", showImages: false });
  });

  it("offers no image button when the message has no remote image", async () => {
    const { api } = fakeApi({ remoteImages: 0 });
    await render(
      wrap(<MessageReader accountId="acc-a" messageId="m1" api={api} />),
    );
    await expect.element(page.getByTitle("Message content")).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Show images" }))
      .not.toBeInTheDocument();
  });

  it("lists attachments as chips with name, size and a download link, without the inline images", async () => {
    const { api } = fakeApi();
    await render(
      wrap(<MessageReader accountId="acc-a" messageId="m1" api={api} />),
    );
    await expect
      .element(page.getByRole("list", { name: "Attachments" }))
      .toBeVisible();
    const chip = page.getByRole("link", { name: "Download quote.pdf" });
    await expect.element(chip).toBeVisible();
    expect(chip.element().textContent).toBe("quote.pdf2 Ko");
    // The glyph comes from the action registry, so it carries the action key.
    expect(
      chip.element().querySelector('[data-action="download"]'),
    ).not.toBeNull();
    await expect
      .element(chip)
      .toHaveAttribute(
        "href",
        "/api/mail/accounts/acc-a/blobs/b1?name=quote.pdf",
      );
    await expect.element(chip).toHaveAttribute("download", "quote.pdf");
    await expect.element(page.getByText("logo.png")).not.toBeInTheDocument();
  });

  it("draws no attachment list for a message without attachments", async () => {
    const { api } = fakeApi({ attachments: [] });
    await render(
      wrap(<MessageReader accountId="acc-a" messageId="m1" api={api} />),
    );
    await expect.element(page.getByTitle("Message content")).toBeVisible();
    await expect
      .element(page.getByRole("list", { name: "Attachments" }))
      .not.toBeInTheDocument();
  });

  it("draws the chips between the header and the body, and the sender icons in the header", async () => {
    const { api } = fakeApi();
    await render(
      <StoryWrapper data={{}}>
        <MessageReader accountId="acc-a" messageId="m1" api={api} />
      </StoryWrapper>,
    );
    const chip = page.getByRole("link", { name: "Download quote.pdf" });
    await expect.element(chip).toBeVisible();
    const header = (
      await page.getByRole("heading", { name: "Quote" }).element()
    ).parentElement!;
    const frame = await page.getByTitle("Message content").element();
    const after = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(header, chip.element())).toBe(true);
    expect(after(chip.element(), frame)).toBe(true);
    for (const name of [
      "Add Zoe to contacts",
      "Create a task from this mail",
      "Add a note on the sender from this mail",
    ]) {
      await expect.element(page.getByRole("button", { name })).toBeVisible();
      expect(
        header.contains(page.getByRole("button", { name }).element()),
      ).toBe(true);
    }
  });

  it("draws the remote-image notice as one line with its button at 360 px", async () => {
    await page.viewport(360, 780);
    try {
      const { api } = fakeApi();
      await render(
        wrap(<MessageReader accountId="acc-a" messageId="m1" api={api} />),
      );
      const notice = page.getByRole("status");
      await expect
        .element(notice)
        .toHaveTextContent("2 remote images blocked.");
      const box = (await notice.element()).getBoundingClientRect();
      expect(box.height).toBeLessThanOrEqual(48);
      const button = page.getByRole("button", { name: "Show images" });
      expect(
        button.element().getBoundingClientRect().width,
      ).toBeGreaterThanOrEqual(44);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
    } finally {
      await page.viewport(1280, 800);
    }
  });

  it("shows an error line, not a half-rendered message, when the server refuses", async () => {
    const api = {
      getContent: async () => {
        throw new Error("403");
      },
    } as unknown as ReaderApi;
    await render(
      wrap(<MessageReader accountId="acc-b" messageId="m1" api={api} />),
    );
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(
        "Cannot load the dataThis message cannot be displayed.",
      );
  });
});

describe("thread view", () => {
  it("shows the reply composer under the message it answers, and keeps that message open", async () => {
    const { api } = fakeApi({ remoteImages: 0 });
    await render(
      wrap(
        <ThreadView
          accountId="acc-a"
          threadId="t1"
          api={api}
          reply={{ messageId: "m1", node: <p>Reply slot</p> }}
        />,
      ),
    );

    await expect.element(page.getByText("Reply slot")).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: /^Zoe/ }))
      .toHaveAttribute("aria-expanded", "true");
  });

  it("opens the latest message and lets the reader open an earlier one", async () => {
    const { api } = fakeApi({ remoteImages: 0 });
    await render(
      wrap(<ThreadView accountId="acc-a" threadId="t1" api={api} />),
    );

    const first = page.getByRole("button", { name: /^Zoe/ });
    const last = page.getByRole("button", { name: /^Adam/ });
    await expect.element(last).toHaveAttribute("aria-expanded", "true");
    await expect.element(first).toHaveAttribute("aria-expanded", "false");

    await first.click();
    await expect.element(first).toHaveAttribute("aria-expanded", "true");
    await expect
      .element(page.getByTitle("Message content").first())
      .toBeVisible();
    await expect
      .element(page.getByText("Conversation of 2 messages"))
      .not.toBeInTheDocument();
  });

  it("draws the subject once, above the collapsed older messages", async () => {
    const { api } = fakeApi({ remoteImages: 0 });
    await render(
      wrap(<ThreadView accountId="acc-a" threadId="t1" api={api} />),
    );
    const subject = page.getByRole("heading", { name: "Quote" });
    await expect.element(subject).toBeVisible();
    const older = page.getByRole("button", { name: /^Zoe/ });
    await expect.element(older).toBeVisible();
    expect(
      subject.element().compareDocumentPosition(older.element()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await older.click();
    await expect.element(older).toHaveAttribute("aria-expanded", "true");
    await expect.element(subject).toBeVisible();
  });

  describe("add the sender to the contacts", () => {
    const stored = {
      users: [],
      organizations: [],
      contacts: [
        {
          ...buildContact({
            id: 1,
            first_name: "Zoe",
            last_name: "Known",
            email_jsonb: [{ email: "known@example.test", type: "Work" }],
          }),
          owner_id: null,
          owner_email: null,
          organization_id: null,
          organization_name: null,
          is_draft: 0,
        },
      ],
    } as unknown as Partial<Db>;

    const reader = (
      from: { name: string | null; email: string },
      dataProvider?: Parameters<typeof StoryWrapper>[0]["dataProvider"],
    ) => (
      <StoryWrapper data={stored} dataProvider={dataProvider}>
        <MessageReader
          accountId="acc-a"
          messageId="m1"
          api={fakeApi({ from: [from] }).api}
        />
      </StoryWrapper>
    );
    const button = () =>
      page.getByRole("button", { name: "Add Zoe Unknown to contacts" });

    it("wraps a long sender name on a 360 px phone instead of overflowing", async () => {
      await page.viewport(360, 780);
      try {
        const name = "Jean-Baptiste de la Tour-Maubourg-Rousseau";
        await render(reader({ name, email: "jb@example.test" }));
        const button = page.getByRole("button", {
          name: `Add ${name} to contacts`,
        });
        await expect.element(button).toBeVisible();
        const add = await button.element();

        expect(add.getBoundingClientRect().right).toBeLessThanOrEqual(360);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
      } finally {
        await page.viewport(1280, 800);
      }
    });

    it("offers the button when no card holds the sender address", async () => {
      await render(reader({ name: "Zoe Unknown", email: "new@example.test" }));
      await expect.element(button()).toBeVisible();
    });

    it("does not draw the button when the sender already has a card", async () => {
      const create = vi.fn();
      await render(
        reader(
          { name: "Zoe Unknown", email: "KNOWN@example.test" },
          { create },
        ),
      );
      await expect.element(page.getByTitle("Message content")).toBeVisible();
      await expect.element(button()).not.toBeInTheDocument();
      expect(create).not.toHaveBeenCalled();
    });

    it("creates one card from the sender name and address, then hides the button", async () => {
      const create = vi.fn().mockResolvedValue({ data: { id: 99 } });
      await render(
        reader({ name: "Zoe Unknown", email: "new@example.test" }, { create }),
      );
      await button().click();

      await expect.poll(() => create.mock.calls.length).toBe(1);
      expect(create.mock.calls[0]![0]).toBe("contacts");
      expect(create.mock.calls[0]![1].data).toMatchObject({
        first_name: "Zoe",
        last_name: "Unknown",
        email_jsonb: [{ email: "new@example.test", type: "Work" }],
      });
      await expect.element(button()).not.toBeInTheDocument();
    });

    it("creates exactly one card when the button is clicked twice", async () => {
      let release: () => void = () => undefined;
      const create = vi.fn(
        () =>
          new Promise<{ data: { id: number } }>((resolve) => {
            release = () => resolve({ data: { id: 99 } });
          }),
      );
      await render(
        reader(
          { name: "Zoe Unknown", email: "new@example.test" },
          { create: create as never },
        ),
      );
      await button().click();
      await button()
        .click({ force: true })
        .catch(() => undefined);
      await expect.poll(() => create.mock.calls.length).toBe(1);
      release();

      await expect.element(button()).not.toBeInTheDocument();
      expect(create).toHaveBeenCalledTimes(1);
    });
  });

  it("shows Try again on failure and fetches the message again", async () => {
    // Arrange
    let calls = 0;
    const api = {
      getContent: async () => {
        calls += 1;
        if (calls === 1) throw new Error("403");
        return { ...base, subject: "Recovered" };
      },
    } as unknown as ReaderApi;
    await render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter>
          <I18nContextProvider value={testI18nProvider}>
            <MessageReader accountId="acc-b" messageId="m1" api={api} />
          </I18nContextProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await expect.element(page.getByRole("alert")).toBeVisible();

    // Act
    await page.getByRole("button", { name: "Try again" }).click();

    // Assert
    await expect
      .element(page.getByRole("article", { name: "Recovered" }))
      .toBeVisible();
  });

  it("reserves the reader area at once and draws the skeleton only after 150 ms", async () => {
    // Arrange: a request that never answers
    const api = {
      getContent: () => new Promise(() => {}),
    } as unknown as ReaderApi;
    await render(
      wrap(<MessageReader accountId="acc-b" messageId="m1" api={api} />),
    );
    const root = () =>
      document.querySelector<HTMLElement>('[data-slot="loading-state"]')!;

    // Assert
    expect(root().style.height).toBe("320px");
    expect(root().querySelector('[data-slot="skeleton"]')).toBeNull();
    await expect
      .poll(() => root().querySelector('[data-slot="skeleton"]'))
      .not.toBeNull();
  });
});
