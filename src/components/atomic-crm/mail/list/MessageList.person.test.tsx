import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { useState } from "react";
import type { DataProvider } from "ra-core";

import { PersonHarness } from "@/test/PersonLinkHarness";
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

const zoe = { id: 7, email_jsonb: [{ email: "zoe@example.test" }] };
const known = () =>
  vi.fn(async () => ({
    data: [zoe],
    total: 1,
  })) as unknown as DataProvider["getList"];
const unknown = () =>
  vi.fn(async () => ({
    data: [],
    total: 0,
  })) as unknown as DataProvider["getList"];

const List = () => {
  const [opened, setOpened] = useState("");
  return (
    <>
      <MessageList
        messages={[message]}
        selected={new Set()}
        onToggle={() => {}}
        onToggleAll={() => {}}
        onOpen={setOpened}
      />
      <output data-testid="opened">{opened}</output>
    </>
  );
};

describe("mail row person link", () => {
  it("opens the hub of the sender from the name on a computer", async () => {
    await page.viewport(1440, 900);
    await render(
      <PersonHarness getList={known()}>
        <List />
      </PersonHarness>,
    );

    const name = page.getByRole("link", { name: "Zoe", exact: true });
    await expect.element(name).toBeVisible();
    await name.click();

    await expect
      .element(page.getByTestId("where"))
      .toHaveTextContent("/contacts/7/show?from=%2Fmail%3Fmessage%3Dm1");
  });

  describe.each([360, 390, 430])("at %i px", (width) => {
    beforeEach(async () => {
      await page.viewport(width, 780);
    });

    it("opens the hub from a 44 px avatar and leaves the name inert", async () => {
      await render(
        <PersonHarness getList={known()}>
          <List />
        </PersonHarness>,
      );

      const avatar = page.getByRole("link", {
        name: "Open the profile of Zoe",
      });
      await expect.element(avatar).toBeVisible();
      const box = avatar.element().getBoundingClientRect();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      await avatar.click();

      await expect
        .element(page.getByTestId("where"))
        .toHaveTextContent("/contacts/7/show?from=%2Fmail%3Fmessage%3Dm1");
    });

    it("still opens the message when the subject is tapped", async () => {
      await render(
        <PersonHarness getList={known()}>
          <List />
        </PersonHarness>,
      );
      await expect
        .element(page.getByRole("link", { name: "Open the profile of Zoe" }))
        .toBeVisible();

      await page.getByRole("button", { name: "Quote" }).click();

      await expect.element(page.getByTestId("opened")).toHaveTextContent("m1");
      await expect
        .element(page.getByTestId("where"))
        .toHaveTextContent("/mail?message=m1");
    });
  });

  it("draws no link for a sender that is not a contact", async () => {
    await page.viewport(390, 780);
    const getList = unknown();
    await render(
      <PersonHarness getList={getList}>
        <List />
      </PersonHarness>,
    );

    await vi.waitFor(() => expect(getList).toHaveBeenCalled());
    await expect.element(page.getByText("Quote")).toBeVisible();
    expect(page.getByRole("link").elements()).toHaveLength(0);
  });
});
