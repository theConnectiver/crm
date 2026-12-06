import { useDataProvider, type DataProvider } from "ra-core";
import { useState } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import type { MailLinksApi } from "../links/mailLinksApi";
import { TaskFromMail } from "./TaskFromMail";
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

/** Lists the tasks and contacts of the data provider, so the test reads what a user would find. */
const Probe = () => {
  const dataProvider = useDataProvider<DataProvider>();
  const [text, setText] = useState("");
  const read = async () => {
    const tasks = await dataProvider.getList("tasks", {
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
      `tasks=${tasks.data.map((t) => `${t.text}/${t.contact_id}`).join("|")};contacts=${contacts.total}`,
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
      <TaskFromMail
        accountId="acc"
        messageId="m1"
        api={readerOf(content)}
        linksApi={links}
      />
      <Probe />
    </StoryWrapper>,
  );
  const icon = page.getByRole("button", {
    name: "Create a task from this mail",
  });
  await expect.element(icon).toBeEnabled();
  return icon;
};

const probe = async () => {
  await page.getByRole("button", { name: "probe" }).click();
  return page.getByTestId("probe");
};

describe("Task from a mail", () => {
  it("creates the task with the subject, the sender's new contact and a stored link, as a 44 px icon", async () => {
    const links = fakeLinks();
    const icon = await open(message(), links.api);
    expect(icon.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(
      44,
    );

    await icon.click();

    await expect
      .element(page.getByText("Task created from the mail"))
      .toBeVisible();
    await expect
      .element(await probe())
      .toHaveTextContent("tasks=Quote for Friday/0;contacts=1");
    expect(links.api.create).toHaveBeenCalledWith(
      "acc",
      expect.objectContaining({
        messageId: "m1",
        threadId: "t1",
        entityType: "task",
      }),
    );
    expect(links.rows.size).toBe(1);
  });

  it("uses the existing contact of the sender and a default text when the subject is empty", async () => {
    const links = fakeLinks();
    const existing = buildContact({
      id: 5,
      email_jsonb: [{ email: "zoe@example.test", type: "Work" }],
    });
    const create = vi.fn(
      async (_resource: string, params: { data: object }) => ({
        data: { id: 7, ...params.data },
      }),
    );
    await page.viewport(360, 740);
    await render(
      <StoryWrapper
        dataProvider={{
          getList: (async () => ({ data: [existing], total: 1 })) as never,
          create: create as never,
        }}
      >
        <TaskFromMail
          accountId="acc"
          messageId="m1"
          api={readerOf(message({ subject: "  " }))}
          linksApi={links.api}
        />
      </StoryWrapper>,
    );
    const icon = page.getByRole("button", {
      name: "Create a task from this mail",
    });
    await expect.element(icon).toBeEnabled();

    await icon.click();

    await expect
      .element(page.getByText("Task created from the mail"))
      .toBeVisible();
    expect(create.mock.calls.map(([resource]) => resource)).toEqual(["tasks"]);
    expect(create.mock.calls[0]![1].data).toMatchObject({
      contact_id: 5,
      text: "Handle this mail",
    });
  });

  it("removes the task, the link and the contact it made when the user taps Undo", async () => {
    const links = fakeLinks();
    const icon = await open(message(), links.api);
    await icon.click();
    await expect
      .element(page.getByText("Task created from the mail"))
      .toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();

    await expect.poll(() => links.rows.size).toBe(0);
    await expect
      .poll(async () => {
        const shown = await probe();
        return shown.element().textContent;
      })
      .toBe("tasks=;contacts=0");
  });

  it("keeps the contact and the second task when the user undoes the first task from the same sender", async () => {
    const links = fakeLinks();
    const icon = await open(message(), links.api);
    await icon.click();
    await expect
      .poll(() => page.getByRole("button", { name: "Undo" }).all().length)
      .toBe(1);
    await expect.element(icon).toBeEnabled();
    await icon.click();
    await expect
      .poll(() => page.getByRole("button", { name: "Undo" }).all().length)
      .toBe(2);

    // Sonner lists the newest toast first: the second button is the older one.
    await page.getByRole("button", { name: "Undo" }).nth(1).click();

    await expect.poll(() => links.rows.size).toBe(1);
    await expect
      .poll(async () => (await probe()).element().textContent)
      .toMatch(/^tasks=Quote for Friday\/\d+;contacts=1$/);
  });
});
