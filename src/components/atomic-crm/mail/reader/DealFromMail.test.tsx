import { useDataProvider, type DataProvider } from "ra-core";
import { useState } from "react";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { afterEach, vi } from "vitest";
import { buildCompany, buildContact, StoryWrapper } from "@/test/StoryWrapper";
import type { MailLinksApi } from "../links/mailLinksApi";
import { DealFromMail } from "./DealFromMail";
import type { MessageContent, ReaderApi } from "./readerApi";

type StoryData = Parameters<typeof StoryWrapper>[0]["data"];
type StoryDataProvider = Parameters<typeof StoryWrapper>[0]["dataProvider"];

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });

type StageDef = {
  id: number;
  pipeline_id: number;
  key: string;
  label: string;
  position: number;
};

/** The pipeline definition the dialog targets: Qualification, placed behind "prospect". */
const qualificationPipeline: StageDef[] = [
  { id: 1, pipeline_id: 1, key: "prospect", label: "Prospect", position: 0 },
  {
    id: 2,
    pipeline_id: 1,
    key: "qualification",
    label: "Qualification",
    position: 1,
  },
  { id: 3, pipeline_id: 1, key: "won", label: "Won", position: 2 },
];

const stubStages = (stages: StageDef[] = qualificationPipeline) => {
  const realFetch = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.includes("/api/meta/pipelines"))
        return Promise.resolve(json([{ id: 1, key: "sales" }]));
      if (url.includes("/api/meta/stages"))
        return Promise.resolve(json(stages));
      return realFetch(input, init);
    },
  );
};

/** Lets a pending keydown handler run and React flush, before asserting an absence. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

afterEach(() => {
  vi.unstubAllGlobals();
});

const message = (over: Partial<MessageContent> = {}): MessageContent => ({
  id: "m1",
  threadId: "t1",
  subject: "Re: Quote for Friday",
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
  options: {
    data?: StoryData;
    dataProvider?: StoryDataProvider;
    width?: number;
    stages?: StageDef[];
  } = {},
) => {
  stubStages(options.stages);
  await page.viewport(options.width ?? 360, 740);
  await render(
    <StoryWrapper
      dataProvider={options.dataProvider}
      data={{
        contacts: [],
        deals: [],
        companies: [
          buildCompany({ id: 7, name: "Acme", website: "acme.test" }),
        ],
        ...options.data,
      }}
    >
      <DealFromMail
        accountId="acc"
        messageId="m1"
        api={readerOf(content)}
        linksApi={links}
      />
      <Probe />
      <input aria-label="probe field" />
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

const dialog = () => page.getByRole("dialog", { name: "Create deal" });
const titleField = () => dialog().getByRole("textbox", { name: "Name" });
const submit = () => dialog().getByRole("button", { name: "Create deal" });

describe("Deal from a mail", () => {
  it("opens a dialog with the cleaned subject, offers the sender's contact card, and creates the deal in Qualification from a 44 px icon", async () => {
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
    await expect.element(dialog()).toBeVisible();
    await expect.element(titleField()).toHaveValue("Quote for Friday");
    await expect
      .element(dialog().getByRole("checkbox", { name: /Create contact/i }))
      .toBeVisible();
    expect(links.rows.size).toBe(0);

    // Act
    await submit().click();

    // Assert
    await expect
      .element(page.getByText("Deal created from the mail"))
      .toBeVisible();
    const shown = await probe();
    await expect
      .poll(() => shown.element().textContent ?? "")
      .toMatch(
        /^deals=Quote for Friday\/qualification\/company7\/contacts1;contacts=1$/,
      );
    expect(links.rows.size).toBe(1);
    expect([...links.rows.values()][0]?.type).toBe("deal");
  });

  it("creates the deal under the title the user edits", async () => {
    // Arrange
    const links = fakeLinks();
    const icon = await open(message(), links.api);
    await icon.click();
    await expect.element(dialog()).toBeVisible();

    // Act
    await userEvent.clear(titleField());
    await userEvent.type(titleField(), "Acme proposal");
    await submit().click();

    // Assert
    const shown = await probe();
    await expect
      .poll(() => shown.element().textContent ?? "")
      .toContain("deals=Acme proposal/qualification/");
  });

  it("leaves the company empty for a sender on a free mail host", async () => {
    // Arrange
    const links = fakeLinks();
    const icon = await open(
      message({ from: [{ name: "Zoe", email: "zoe@gmail.com" }] }),
      links.api,
    );
    await icon.click();
    await expect.element(dialog()).toBeVisible();

    // Act
    await submit().click();

    // Assert
    await expect
      .element(page.getByText("Deal created from the mail"))
      .toBeVisible();
    const shown = await probe();
    await expect
      .poll(() => shown.element().textContent ?? "")
      .toContain("companynone");
  });

  it("opens the dialog with D outside any field", async () => {
    // Arrange
    const links = fakeLinks();
    await open(message(), links.api);

    // Act
    await userEvent.keyboard("d");

    // Assert
    await expect.element(dialog()).toBeVisible();
    await expect.element(titleField()).toHaveValue("Quote for Friday");
    expect(document.querySelectorAll("[role='dialog']")).toHaveLength(1);
  });

  it("ignores D typed in a field, then opens the dialog once focus leaves it", async () => {
    // Arrange
    const links = fakeLinks();
    await open(message(), links.api);
    await userEvent.click(page.getByRole("textbox", { name: "probe field" }));

    // Act
    await userEvent.keyboard("d");
    await settle();

    // Assert
    expect(document.querySelectorAll("[role='dialog']")).toHaveLength(0);

    // Act: leave the field, then press D validly
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard("d");

    // Assert
    await expect.element(dialog()).toBeVisible();
    expect(document.querySelectorAll("[role='dialog']")).toHaveLength(1);
  });

  it("ignores a D keydown composed by an IME, then opens the dialog on a plain D", async () => {
    // Arrange
    const links = fakeLinks();
    await open(message(), links.api);

    // Act
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "d",
        isComposing: true,
        bubbles: true,
      }),
    );
    await settle();

    // Assert
    expect(document.querySelectorAll("[role='dialog']")).toHaveLength(0);

    // Act
    await userEvent.keyboard("d");

    // Assert
    await expect.element(dialog()).toBeVisible();
    expect(document.querySelectorAll("[role='dialog']")).toHaveLength(1);
  });

  it("creates the deal in the first stage when the pipeline has no Qualification stage", async () => {
    // Arrange
    const links = fakeLinks();
    const icon = await open(message(), links.api, {
      stages: [
        {
          id: 1,
          pipeline_id: 1,
          key: "prospect",
          label: "Prospect",
          position: 0,
        },
        { id: 2, pipeline_id: 1, key: "won", label: "Won", position: 1 },
      ],
    });
    await icon.click();
    await expect.element(dialog()).toBeVisible();

    // Act
    await submit().click();

    // Assert
    await expect
      .element(page.getByText("Deal created from the mail"))
      .toBeVisible();
    const shown = await probe();
    await expect
      .poll(() => shown.element().textContent ?? "")
      .toContain("deals=Quote for Friday/prospect/");
  });

  it("creates the deal without a contact when the user unticks Create contact for an unknown sender", async () => {
    // Arrange
    const links = fakeLinks();
    const icon = await open(message(), links.api);
    await icon.click();
    await expect.element(dialog()).toBeVisible();
    const createContact = dialog().getByRole("checkbox", {
      name: /Create contact/i,
    });
    await expect.element(createContact).toBeChecked();
    await createContact.click();
    await expect.element(createContact).not.toBeChecked();

    // Act
    await submit().click();

    // Assert
    await expect
      .element(page.getByText("Deal created from the mail"))
      .toBeVisible();
    const shown = await probe();
    await expect
      .poll(() => shown.element().textContent ?? "")
      .toMatch(
        /^deals=Quote for Friday\/qualification\/company7\/contacts0;contacts=0$/,
      );
    expect(links.rows.size).toBe(1);
  });

  it("does not offer a contact card when the sender is already a contact", async () => {
    // Arrange
    const links = fakeLinks();
    const icon = await open(message(), links.api, {
      data: {
        contacts: [
          buildContact({
            id: 1,
            email_jsonb: [{ email: "zoe@acme.test", type: "Work" }],
          }),
        ],
      },
    });

    // Act
    await icon.click();

    // Assert
    await expect.element(dialog()).toBeVisible();
    await expect
      .element(dialog().getByRole("checkbox", { name: /Create contact/i }))
      .not.toBeInTheDocument();
  });

  it("disables the submit button while the title is empty", async () => {
    // Arrange
    const links = fakeLinks();
    const icon = await open(message(), links.api);
    await icon.click();
    await expect.element(dialog()).toBeVisible();

    // Act
    await userEvent.clear(titleField());

    // Assert
    await expect.element(submit()).toBeDisabled();
  });

  it("ignores D while another dialog is open, then opens the deal dialog once it closes", async () => {
    // Arrange
    const links = fakeLinks();
    await open(message(), links.api);
    const other = document.createElement("div");
    other.setAttribute("role", "dialog");
    other.setAttribute("aria-label", "Other dialog");
    document.body.appendChild(other);

    // Act
    await userEvent.keyboard("d");
    await settle();

    // Assert
    expect(document.querySelectorAll("[role='dialog']")).toHaveLength(1);
    expect(document.querySelector("[role='dialog']")).toBe(other);

    // Act: the other dialog closes, then D is pressed validly
    other.remove();
    await userEvent.keyboard("d");

    // Assert
    await expect.element(dialog()).toBeVisible();
    expect(document.querySelectorAll("[role='dialog']")).toHaveLength(1);
  });

  it("keeps the dialog open with the error message when the deal cannot be created", async () => {
    // Arrange
    const links = fakeLinks();
    const icon = await open(message(), links.api, {
      data: {
        contacts: [
          buildContact({
            id: 1,
            email_jsonb: [{ email: "zoe@acme.test", type: "Work" }],
          }),
        ],
      },
      dataProvider: {
        create: async () => {
          throw new Error("boom");
        },
      },
    });
    await icon.click();
    await expect.element(dialog()).toBeVisible();

    // Act
    await submit().click();

    // Assert
    await expect
      .element(dialog().getByRole("alert"))
      .toHaveTextContent(
        "The deal could not be created. Try again in a moment.",
      );
    await expect.element(dialog()).toBeVisible();
    expect(links.rows.size).toBe(0);
  });

  it("removes the deal, its link and the contact it made when the user taps Annuler", async () => {
    // Arrange
    const links = fakeLinks();
    const icon = await open(message(), links.api);
    await icon.click();
    await expect.element(dialog()).toBeVisible();
    await submit().click();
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
