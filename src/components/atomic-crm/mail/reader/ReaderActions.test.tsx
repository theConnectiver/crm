import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import { ReaderActions } from "./ReaderActions";
import type { ReaderApi } from "./readerApi";

// Audit M15, reader part: on a touch screen the name of an icon is shown by a
// long press (the tooltip needs a hover), so every action of the reading bar
// must be an IconAction.

const touch = (target: Element, type: string) =>
  target.dispatchEvent(
    new PointerEvent(type, { pointerType: "touch", bubbles: true }),
  );

describe("Reading pane actions on a phone", () => {
  it("draws every action as a 44 px icon button that shows its name on a long press", async () => {
    await page.viewport(360, 740);
    const onReply = vi.fn();
    await render(
      <StoryWrapper>
        <ReaderActions
          openId="m1"
          junkId="junk"
          inTrash={false}
          disabled={false}
          onBack={() => {}}
          onReply={onReply}
          onAct={() => {}}
        />
      </StoryWrapper>,
    );
    const bar = page.getByRole("group", { name: "Message actions" });
    await expect.element(bar).toBeVisible();
    const buttons = [...bar.element().querySelectorAll("button")];
    expect(buttons).toHaveLength(8);
    for (const button of buttons) {
      expect(button.dataset.action).toBeTruthy();
      expect(button.textContent).toBe("");
      expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
      expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }

    const reply = page.getByRole("button", { name: "Reply", exact: true });
    touch(reply.element(), "pointerdown");
    await expect
      .element(page.getByText("Reply", { exact: true }).first(), {
        timeout: 2000,
      })
      .toBeVisible();
    touch(reply.element(), "pointerup");
    expect(onReply).not.toHaveBeenCalled();
  });

  for (const width of [360, 390, 430]) {
    it(`keeps the whole bar on one line inside the screen at ${width} px`, async () => {
      await page.viewport(width, 740);
      try {
        await render(
          <StoryWrapper>
            <ReaderActions
              openId="m1"
              junkId="junk"
              inTrash={false}
              disabled={false}
              onBack={() => {}}
              onReply={() => {}}
              onAct={() => {}}
            />
          </StoryWrapper>,
        );
        const bar = page.getByRole("group", { name: "Message actions" });
        await expect.element(bar).toBeVisible();
        const buttons = [...bar.element().querySelectorAll("button")];
        expect(buttons).toHaveLength(8);
        const tops = new Set(
          buttons.map((b) => Math.round(b.getBoundingClientRect().top)),
        );
        expect(tops.size).toBe(1);
        for (const button of buttons) {
          const box = button.getBoundingClientRect();
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(width);
        }
        expect(
          [...bar.element().querySelectorAll("[data-separator]")].every(
            (separator) => getComputedStyle(separator).display === "none",
          ),
        ).toBe(true);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      } finally {
        await page.viewport(1280, 800);
      }
    });
  }
});

describe("Reading pane actions on a computer", () => {
  it("draws the actions as three groups on one line, back hidden", async () => {
    await page.viewport(1280, 800);
    await render(
      <StoryWrapper>
        <div className="@container">
          <ReaderActions
            openId="m1"
            junkId="junk"
            inTrash={false}
            disabled={false}
            onBack={() => {}}
            onReply={() => {}}
            onAct={() => {}}
          />
        </div>
      </StoryWrapper>,
    );
    const bar = page.getByRole("group", { name: "Message actions" });
    await expect.element(bar).toBeVisible();
    expect(
      getComputedStyle(bar.element().querySelector('[data-action="back"]')!)
        .display,
    ).toBe("none");
    const x = (name: string) =>
      page
        .getByRole("button", { name, exact: true })
        .element()
        .getBoundingClientRect().left;
    const separators = [...bar.element().querySelectorAll("[data-separator]")];
    expect(separators).toHaveLength(2);
    const sx = separators.map((s) => s.getBoundingClientRect().left);
    expect(x("Reply")).toBeLessThan(x("Reply to all"));
    expect(x("Forward")).toBeLessThan(sx[0]!);
    expect(sx[0]!).toBeLessThan(x("Unread"));
    expect(x("Junk")).toBeLessThan(sx[1]!);
    expect(sx[1]!).toBeLessThan(x("Delete"));
    const tops = new Set(
      [...bar.element().querySelectorAll("button")]
        .filter((b) => b.getBoundingClientRect().width > 0)
        .map((b) => Math.round(b.getBoundingClientRect().top)),
    );
    expect(tops.size).toBe(1);
  });
});

describe("Reading pane sender icons on a computer", () => {
  it("draws the sender icons in the bar, each named by its tooltip", async () => {
    await page.viewport(1440, 900);
    const api = {
      getContent: vi.fn(async () => ({
        replyTo: [],
        document: "",
        text: "",
        id: "m1",
        threadId: null,
        subject: "Quote",
        from: [{ name: "Zoe", email: "zoe@example.test" }],
        to: [],
        cc: [],
        attachments: [],
        remoteImages: 0,
        imagesShown: false,
        receivedAt: null,
      })),
    } as unknown as ReaderApi;
    await render(
      <StoryWrapper data={{}}>
        <div className="@container w-[1000px]">
          <ReaderActions
            accountId="acc-a"
            readerApi={api}
            openId="m1"
            junkId={null}
            inTrash={false}
            disabled={false}
            onBack={() => {}}
            onReply={() => {}}
            onAct={() => {}}
          />
        </div>
      </StoryWrapper>,
    );
    const bar = page.getByRole("group", { name: "Message actions" });
    await expect
      .element(
        bar.getByRole("button", { name: "Create a task from this mail" }),
      )
      .toBeVisible();
    await expect
      .element(bar.getByRole("button", { name: "Add Zoe to contacts" }))
      .toBeVisible();
  });
});
