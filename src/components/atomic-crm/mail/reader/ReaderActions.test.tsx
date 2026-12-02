import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import { ReaderActions } from "./ReaderActions";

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
});
