import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import type { DataProvider } from "ra-core";

import { PersonHarness } from "@/test/PersonLinkHarness";
import { MessageReader } from "./MessageReader";
import type { MessageContent, ReaderApi } from "./readerApi";

const content: MessageContent = {
  id: "m1",
  threadId: "t1",
  subject: "Quote",
  from: [{ name: "Zoe", email: "zoe@example.test" }],
  to: [],
  cc: [],
  replyTo: [],
  receivedAt: "2026-11-20T10:00:00Z",
  document: "<p>Hello</p>",
  text: "",
  remoteImages: 0,
  imagesShown: false,
  attachments: [],
};

const api = {
  async getContent() {
    return content;
  },
} as unknown as ReaderApi;

const zoe = { id: 7, email_jsonb: [{ email: "zoe@example.test" }] };

describe("message reader person link", () => {
  it("opens the hub of a known sender from the icon and from the name, and offers no create icon", async () => {
    const getList = vi.fn(async () => ({
      data: [zoe],
      total: 1,
    })) as unknown as DataProvider["getList"];
    await render(
      <PersonHarness getList={getList}>
        <MessageReader accountId="acc-a" messageId="m1" api={api} />
      </PersonHarness>,
    );

    const icon = page.getByRole("link", { name: "Open the profile of Zoe" });
    await expect.element(icon).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Add Zoe to contacts" }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole("link", { name: "Zoe <zoe@example.test>" }))
      .toBeVisible();

    await icon.click();

    await expect
      .element(page.getByTestId("where"))
      .toHaveTextContent("/contacts/7/show?from=%2Fmail%3Fmessage%3Dm1");
  });

  it("offers the create-contact icon and no profile icon for an unknown sender", async () => {
    const getList = vi.fn(async () => ({
      data: [],
      total: 0,
    })) as unknown as DataProvider["getList"];
    await render(
      <PersonHarness getList={getList}>
        <MessageReader accountId="acc-a" messageId="m1" api={api} />
      </PersonHarness>,
    );

    await expect
      .element(page.getByRole("button", { name: "Add Zoe to contacts" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Open the profile of Zoe" }))
      .not.toBeInTheDocument();
  });
});
