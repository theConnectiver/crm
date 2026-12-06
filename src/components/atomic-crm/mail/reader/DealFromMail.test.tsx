import { useDataProvider, type DataProvider } from "ra-core";
import { useState } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { buildCompany, StoryWrapper } from "@/test/StoryWrapper";
import type { MailLinksApi } from "../links/mailLinksApi";
import { DealFromMail } from "./DealFromMail";
import type { MessageContent, ReaderApi } from "./readerApi";

const message = (over: Partial<MessageContent> = {}): MessageContent => ({
  id: "m1",
  threadId: "t1",
  subject: "Quote for Friday",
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

const fakeLinks = () => {
  const rows = new Map<number, { entityId: number; type: string }>();
  const api: MailLinksApi = {
    create: vi.fn(async (_account, link) => {
      const id = rows.size + 1;
      rows.set(id, { entityId: link.entityId, type: link.entityType });
      return {
        id,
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

/** Reads the deals and the contacts a user would find after the action. */
const Probe = () => {
  const dataProvider = useDataProvider<DataProvider>();
  const [text, setText] = useState("");
  const read = async () => {
    const deals = await dataProvider.getList("deals", {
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
      `deals=${deals.data
        .map(
          (d) =>
            `${d.name}/${d.stage}/company${d.company_id ?? "none"}/contacts${(d.contact_ids ?? []).length}`,
        )
        .join("|")};contacts=${contacts.total}`,
    );
  };
  return (
    <>
      <button onClick={() => void read()}>probe</button>
      <p data-testid="probe">{text}</p>
    </>
  );
};

const open = async (
  content: MessageContent,
  links: MailLinksApi,
  width = 360,
) => {
  await page.viewport(width, 740);
  await render(
    <StoryWrapper
      data={{
        contacts: [],
        deals: [],
        companies: [
          buildCompany({ id: 7, name: "Acme", website: "acme.test" }),
        ],
      }}
    >
      <DealFromMail
        accountId="acc"
        messageId="m1"
        api={readerOf(content)}
        linksApi={links}
      />
      <Probe />
    </StoryWrapper>,
  );
  const icon = page.getByRole("button", {
    name: "Create a deal from this mail",
  });
  await expect.element(icon).toBeEnabled();
  return icon;
};

const probe = async () => {
  await page.getByRole("button", { name: "probe" }).click();
  return page.getByTestId("probe");
};

describe("Deal from a mail", () => {
  it("creates a deal named after the subject with the sender as contact and the company of the sender's domain, from a 44 px icon", async () => {
    // Arrange
    const links = fakeLinks();
    const icon = await open(message(), links.api);
    expect(icon.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(
      44,
    );
    expect(
      icon.element().getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44);

    // Act
    await icon.click();

    // Assert
    await expect
      .element(page.getByText("Deal created from the mail"))
      .toBeVisible();
    const shown = await probe();
    await expect
      .poll(() => shown.element().textContent ?? "")
      .toMatch(
        /^deals=Quote for Friday\/[^/]+\/company7\/contacts1;contacts=1$/,
      );
    expect(links.rows.size).toBe(1);
    expect([...links.rows.values()][0]?.type).toBe("deal");
  });

  it("leaves the company empty for a sender on a free mail host", async () => {
    // Arrange
    const links = fakeLinks();
    const icon = await open(
      message({ from: [{ name: "Zoe", email: "zoe@gmail.com" }] }),
      links.api,
    );

    // Act
    await icon.click();

    // Assert
    await expect
      .element(page.getByText("Deal created from the mail"))
      .toBeVisible();
    const shown = await probe();
    await expect
      .poll(() => shown.element().textContent ?? "")
      .toContain("companynone");
  });

  it("removes the deal, its link and the contact it made when the user taps Annuler", async () => {
    // Arrange
    const links = fakeLinks();
    const icon = await open(message(), links.api);
    await icon.click();
    await expect
      .element(page.getByText("Deal created from the mail"))
      .toBeVisible();

    // Act
    await page.getByRole("button", { name: "Undo" }).click();

    // Assert
    await expect.poll(() => links.rows.size).toBe(0);
    await expect
      .poll(async () => (await probe()).element().textContent)
      .toBe("deals=;contacts=0");
  });
});
