import { useDataProvider, type DataProvider } from "ra-core";
import { useState } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { MailLinksApi } from "../links/mailLinksApi";
import { NoteFromMail } from "./NoteFromMail";
import type { MessageContent, ReaderApi } from "./readerApi";

const message = (over: Partial<MessageContent> = {}): MessageContent => ({
  id: "m1",
  threadId: "t1",
  subject: "Quote for Friday",
  from: [{ name: "Zoe Martin", email: "zoe@example.test" }],
  to: [],
  cc: [],
  replyTo: [],
  receivedAt: "2026-11-20T10:00:00Z",
  document: "",
  text: "",
  remoteImages: 0,
  imagesShown: false,
  attachments: [],
  ...over,
});

const readerOf = (content: MessageContent): ReaderApi => ({
  getContent: async () => content,
  getThread: async () => ({ threadId: "t1", items: [] }),
  getAppointments: async () => ({
    messageId: "m1",
    candidates: [],
    outcome: null,
  }),
  setOutcome: async () => {},
  clearOutcome: async () => {},
});

/** A links client that keeps its rows in memory. */
const fakeLinks = () => {
  const rows = new Map<number, { entityId: number }>();
  const api: MailLinksApi = {
    create: vi.fn(async (_account, link) => {
      rows.set(rows.size + 1, { entityId: link.entityId });
      return {
        id: rows.size,
        account_id: "acc",
        message_id: link.messageId,
        thread_id: link.threadId ?? null,
        entity_type: link.entityType,
        entity_id: link.entityId,
        created_at: "",
      };
    }),
    forEntity: vi.fn(async () => []),
    remove: vi.fn(async (_account, id) => {
      rows.delete(id);
    }),
  };
  return { api, rows };
};

/** Lists the notes and contacts of the data provider, so the test reads what a user would find. */
const Probe = () => {
  const dataProvider = useDataProvider<DataProvider>();
  const [text, setText] = useState("");
  const read = async () => {
    const notes = await dataProvider.getList("contact_notes", {
      pagination: { page: 1, perPage: 50 },
      sort: { field: "id", order: "ASC" },
      filter: {},
    });
    const contacts = await dataProvider.getList("contacts", {
      pagination: { page: 1, perPage: 50 },
      sort: { field: "id", order: "ASC" },
      filter: {},
    });
    setText(
      `notes=${notes.data.map((n) => n.text).join("|")};contacts=${contacts.total}`,
    );
  };
  return (
    <>
      <button onClick={() => void read()}>probe</button>
      <p data-testid="probe">{text}</p>
    </>
  );
};

const open = async (content: MessageContent, links: MailLinksApi) => {
  await page.viewport(360, 740);
  await render(
    <StoryWrapper data={{ contacts: [] }}>
      <NoteFromMail
        accountId="acc"
        messageId="m1"
        api={readerOf(content)}
        linksApi={links}
      />
      <Probe />
    </StoryWrapper>,
  );
  const icon = page.getByRole("button", {
    name: "Add a note on the sender from this mail",
  });
  await expect.element(icon).toBeEnabled();
  return icon;
};

const probe = async () => {
  await page.getByRole("button", { name: "probe" }).click();
  return page.getByTestId("probe");
};

describe("Note from a mail", () => {
  it("adds a note with subject, date and sender but not the body, links it, as a 44 px icon", async () => {
    const links = fakeLinks();
    const icon = await open(
      message({ text: "SECRET BODY", document: "<p>SECRET BODY</p>" }),
      links.api,
    );
    expect(icon.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(
      44,
    );

    await icon.click();

    await expect
      .element(page.getByText("Note added from the mail"))
      .toBeVisible();
    const shown = await probe();
    await expect
      .poll(() => shown.element().textContent ?? "")
      .toMatch(
        /Quote for Friday[\s\S]*2026-11-20[\s\S]*zoe@example\.test[\s\S]*_From a mail_/,
      );
    expect(shown.element().textContent).not.toContain("SECRET BODY");
    expect(links.api.create).toHaveBeenCalledWith(
      "acc",
      expect.objectContaining({
        messageId: "m1",
        threadId: "t1",
        entityType: "note",
      }),
    );
    expect(links.rows.size).toBe(1);
  });

  it("removes the note, the link and the contact it made when the user taps Annuler", async () => {
    const links = fakeLinks();
    const icon = await open(message(), links.api);
    await icon.click();
    await expect
      .element(page.getByText("Note added from the mail"))
      .toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();

    await expect.poll(() => links.rows.size).toBe(0);
    await expect
      .poll(async () => (await probe()).element().textContent)
      .toBe("notes=;contacts=0");
  });
});
