import { useState } from "react";
import { vi } from "vitest";
import { I18nContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { testI18nProvider } from "../../providers/commons/i18nProvider";
import type { Mailbox } from "../mailbox-switch/mailApi";
import { MAIL_DRAG_TYPE, writeMailDrag } from "../dragPayload";
import { AccountsNav } from "./AccountsNav";

const box = (
  id: string,
  name: string,
  role: string | null,
  extra: Partial<Mailbox> = {},
): Mailbox => ({
  id,
  name,
  role,
  parentId: null,
  sortOrder: 1,
  totalEmails: 3,
  unreadEmails: 0,
  isSubscribed: true,
  ...extra,
});

const accounts = [
  { accountId: "a", email: "admin@example.test" },
  { accountId: "b", email: "contact@example.test" },
];
const folders = {
  a: [
    box("a-in", "Inbox", "inbox", { unreadEmails: 2 }),
    box("a-ar", "Archive", "archive"),
    box("a-c", "Clients", null),
  ],
  b: [box("b-in", "Inbox", "inbox", { unreadEmails: 4 })],
};

const Harness = () => {
  const [picked, setPicked] = useState("none");
  return (
    <I18nContextProvider value={testI18nProvider}>
      <AccountsNav
        accounts={accounts}
        folders={folders}
        activeAccountId="a"
        activeFolderId="a-in"
        unifiedActive={false}
        unifiedUnread={6}
        error={null}
        onUnified={() => setPicked("unified")}
        onSelect={(acc, id) => setPicked(`${acc}/${id}`)}
      />
      <p>Picked: {picked}</p>
    </I18nContextProvider>
  );
};

describe("accounts navigation", () => {
  beforeEach(() => window.localStorage.clear());

  it("lists every account with its folders, Archives included", async () => {
    await render(<Harness />);
    await expect.element(page.getByText("admin@example.test")).toBeVisible();
    await expect.element(page.getByText("contact@example.test")).toBeVisible();
    await expect.element(page.getByText("Archive")).toBeVisible();
    await expect.element(page.getByText("Clients")).toBeVisible();
  });

  it("opens the unified inbox from the entry at the top", async () => {
    const screen = await render(<Harness />);
    await page.getByRole("button", { name: /All inboxes/ }).click();
    await expect.element(screen.getByText("Picked: unified")).toBeVisible();
  });

  it("opens a folder of the second account", async () => {
    const screen = await render(<Harness />);
    await page.getByRole("button", { name: /Inbox/ }).nth(1).click();
    await expect.element(screen.getByText("Picked: b/b-in")).toBeVisible();
  });

  it("folds an account and remembers it", async () => {
    await render(<Harness />);
    await page
      .getByRole("button", { name: /Collapse mailbox admin@example.test/ })
      .click();
    await expect.element(page.getByText("Clients")).not.toBeInTheDocument();
    expect(window.localStorage.getItem("crm.mail.collapsedAccounts")).toBe(
      '["a"]',
    );
  });

  it("shows a quiet unavailable line with a retry when a mailbox fails to load", async () => {
    const retry = vi.fn();
    await render(
      <I18nContextProvider value={testI18nProvider}>
        <AccountsNav
          accounts={accounts}
          folders={{ b: folders.b }}
          folderStates={{ a: { isError: true, retry } }}
          activeAccountId="b"
          activeFolderId="b-in"
          unifiedActive={false}
          unifiedUnread={4}
          error={null}
          onUnified={() => {}}
          onSelect={() => {}}
        />
      </I18nContextProvider>,
    );
    await expect.element(page.getByText("Mailbox unavailable")).toBeVisible();
    await expect.element(page.getByText("Inbox")).toBeVisible();
    await page.getByRole("button", { name: "Retry" }).click();
    expect(retry).toHaveBeenCalledOnce();
  });

  it("says there is no folder when a mailbox holds none", async () => {
    await render(
      <I18nContextProvider value={testI18nProvider}>
        <AccountsNav
          accounts={accounts}
          folders={{ a: [], b: folders.b }}
          activeAccountId="b"
          activeFolderId="b-in"
          unifiedActive={false}
          unifiedUnread={4}
          error={null}
          onUnified={() => {}}
          onSelect={() => {}}
        />
      </I18nContextProvider>,
    );
    await expect.element(page.getByText("No folders")).toBeVisible();
  });

  it("warns and keeps folding when the browser blocks storage", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await render(<Harness />);
    await page
      .getByRole("button", { name: /Collapse mailbox admin@example.test/ })
      .click();
    await expect.element(page.getByText("Clients")).not.toBeInTheDocument();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("accounts nav"),
      expect.any(Error),
    );
    vi.restoreAllMocks();
  });
});

describe("accounts navigation: mail drop", () => {
  beforeEach(() => window.localStorage.clear());

  const drag = (accountId = "a") => {
    const transfer = new DataTransfer();
    writeMailDrag(transfer, {
      v: 1,
      accountId,
      messages: [{ id: "m1", threadId: null, subject: "Quote" }],
    });
    return transfer;
  };
  const fire = (el: Element, type: string, dataTransfer: DataTransfer) =>
    el.dispatchEvent(
      new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }),
    );
  const setup = async () => {
    const onDropMail = vi.fn();
    await render(
      <I18nContextProvider value={testI18nProvider}>
        <AccountsNav
          accounts={accounts}
          folders={folders}
          activeAccountId="a"
          activeFolderId="a-in"
          unifiedActive={false}
          unifiedUnread={0}
          error={null}
          onUnified={() => {}}
          onSelect={() => {}}
          onDropMail={onDropMail}
        />
      </I18nContextProvider>,
    );
    const row = (name: RegExp) =>
      page.getByRole("button", { name }).first().element();
    return { onDropMail, row };
  };

  it("hands the dropped mail and the folder to the drop handler", async () => {
    const { onDropMail, row } = await setup();
    const target = row(/Archive/);

    fire(target, "drop", drag());

    expect(onDropMail).toHaveBeenCalledTimes(1);
    expect(onDropMail.mock.calls[0]![0]).toBe("a");
    expect(onDropMail.mock.calls[0]![1].id).toBe("a-ar");
    expect(onDropMail.mock.calls[0]![2].messages[0].id).toBe("m1");
  });

  it("accepts a mail drag over a folder and refuses any other drag", async () => {
    const { row } = await setup();
    const target = row(/Clients/);
    const other = new DataTransfer();
    other.setData("text/plain", "hello");

    const accepted = !fire(target, "dragover", drag());
    const refused = !fire(target, "dragover", other);

    expect(accepted).toBe(true);
    expect(refused).toBe(false);
    expect(drag().types).toContain(MAIL_DRAG_TYPE);
  });

  it("marks the folder under the drag and clears the mark on leave", async () => {
    const { row } = await setup();
    const target = row(/Clients/);

    fire(target, "dragenter", drag());
    await expect
      .poll(() => target.getAttribute("data-drop-target"))
      .toBe("true");
    fire(target, "dragleave", drag());

    await expect.poll(() => target.getAttribute("data-drop-target")).toBeNull();
  });
});
