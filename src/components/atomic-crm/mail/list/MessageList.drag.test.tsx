import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import { readMailDrag } from "../dragPayload";
import type { MailMessage } from "../mailbox-switch/mailApi";
import { MessageList } from "./MessageList";

const message: MailMessage = {
  id: "m1",
  threadId: "t1",
  mailboxIds: { inbox: true },
  keywords: {},
  from: [{ name: "Zoe", email: "zoe@example.test" }],
  subject: "Quote",
  preview: "Hello",
  receivedAt: "2026-11-20T10:00:00Z",
  size: 10,
  hasAttachment: false,
};

const list = (accountId?: string) => (
  <StoryWrapper>
    <MessageList
      accountId={accountId}
      messages={[message]}
      selected={new Set()}
      onToggle={() => {}}
      onToggleAll={() => {}}
    />
  </StoryWrapper>
);

describe("Mail row drag", () => {
  it("starts a drag that carries the account and the message when the account is known", async () => {
    await render(list("acc"));
    await expect.element(page.getByRole("listitem")).toBeVisible();
    const row = page.getByRole("listitem").element() as HTMLElement;
    const transfer = new DataTransfer();

    row.dispatchEvent(
      new DragEvent("dragstart", { bubbles: true, dataTransfer: transfer }),
    );

    expect(row.draggable).toBe(true);
    expect(readMailDrag(transfer)).toEqual({
      v: 1,
      accountId: "acc",
      messages: [{ id: "m1", threadId: "t1", subject: "Quote" }],
    });
  });

  it("is not draggable without an account", async () => {
    await render(list());
    await expect.element(page.getByRole("listitem")).toBeVisible();

    expect(
      (page.getByRole("listitem").element() as HTMLElement).draggable,
    ).toBe(false);
  });
});
