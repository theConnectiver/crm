import {
  useDataProvider,
  ResourceContextProvider,
  type DataProvider,
} from "ra-core";
import { useState } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import {
  buildCompany,
  buildDeal,
  createCrmDb,
  StoryWrapper,
} from "@/test/StoryWrapper";
import { createDataProvider } from "../providers/fakerest";
import { cloneDeep } from "lodash";
import { writeMailDrag } from "../mail/dragPayload";
import DealList from "./DealList";

type Data = Parameters<typeof StoryWrapper>[0]["data"];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const MESSAGE = {
  id: "m1",
  threadId: "t1",
  subject: "Quote for Friday",
  from: [{ name: "Zoe Martin", email: "zoe@acme.test" }],
  to: [],
  cc: [],
  replyTo: [],
  receivedAt: "2026-11-20T10:00:00Z",
  document: "",
  text: "SECRET BODY",
  remoteImages: 0,
  imagesShown: false,
  attachments: [],
};

/** The mail and links routes the board talks to, kept in memory. */
const stubMailApi = ({ failLinkCreate = false } = {}) => {
  const realFetch = globalThis.fetch;
  const rows: { id: number; message_id: string; entity_id: number }[] = [];
  vi.stubGlobal(
    "fetch",
    (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.includes("/api/meta/pipelines"))
        return Promise.resolve(json([{ id: 1, key: "sales" }]));
      if (url.includes("/api/meta/stages"))
        return Promise.resolve(
          json(
            [
              { key: "lead", label: "Piste" },
              { key: "signed", label: "Signée" },
            ].map((stage, position) => ({
              ...stage,
              id: position + 1,
              pipeline_id: 1,
              position,
            })),
          ),
        );
      if (url.includes("/messages/m1/content"))
        return Promise.resolve(json(MESSAGE));
      if (url.includes("/api/mail/accounts/acc/links")) {
        if (method === "POST" && failLinkCreate)
          return Promise.resolve(json({ error: "boom" }, 500));
        if (method === "POST") {
          const body = JSON.parse(String(init?.body));
          const row = {
            id: rows.length + 1,
            message_id: body.messageId,
            entity_id: body.entityId,
          };
          rows.push(row);
          return Promise.resolve(
            json(
              {
                ...row,
                account_id: "acc",
                thread_id: body.threadId,
                entity_type: body.entityType,
                created_at: "",
              },
              201,
            ),
          );
        }
        if (method === "DELETE") {
          const id = Number(url.split("/").pop());
          const at = rows.findIndex((row) => row.id === id);
          if (at >= 0) rows.splice(at, 1);
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        const entityId = Number(
          new URL(url, "http://x").searchParams.get("entityId"),
        );
        return Promise.resolve(
          json({
            links: rows
              .filter((row) => row.entity_id === entityId)
              .map((row) => ({
                ...row,
                account_id: "acc",
                thread_id: null,
                entity_type: "deal",
                created_at: "",
              })),
          }),
        );
      }
      return realFetch(input, init);
    },
  );
  return rows;
};

/** Reads the deal notes of the data provider as a user would find them. */
const Probe = () => {
  const dataProvider = useDataProvider<DataProvider>();
  const [text, setText] = useState("");
  const read = async () => {
    const notes = await dataProvider.getList("deal_notes", {
      pagination: { page: 1, perPage: 50 },
      sort: { field: "id", order: "ASC" },
      filter: {},
    });
    const deals = await dataProvider.getList("deals", {
      pagination: { page: 1, perPage: 50 },
      sort: { field: "id", order: "ASC" },
      filter: {},
    });
    const lead = deals.data
      .filter((d) => d.stage === "lead")
      .sort((a, b) => a.index - b.index);
    setText(
      `notes=${notes.data.map((n) => n.text).join("|")};lead=${lead.map((d) => `${d.name}:${d.index}`).join(",")}`,
    );
  };
  return (
    <>
      <button onClick={() => read().catch(() => setText("read failed"))}>
        probe
      </button>
      <p data-testid="probe">{text}</p>
    </>
  );
};

/** Every deal as "name:stage:index", plus a button to move one to another stage. */
const AllDeals = () => {
  const dataProvider = useDataProvider<DataProvider>();
  const [text, setText] = useState("");
  return (
    <>
      <button
        onClick={() =>
          void dataProvider
            .getList("deals", {
              pagination: { page: 1, perPage: 50 },
              sort: { field: "id", order: "ASC" },
              filter: {},
            })
            .then(({ data }) =>
              setText(
                data.map((d) => `${d.name}:${d.stage}:${d.index}`).join(","),
              ),
            )
        }
      >
        all deals
      </button>
      <button
        onClick={() =>
          void dataProvider.update("deals", {
            id: 3,
            data: { stage: "signed", index: 0 },
            previousData: {},
          })
        }
      >
        move C
      </button>
      <p data-testid="all-deals">{text}</p>
    </>
  );
};

const allDeals = async () => {
  await page.getByRole("button", { name: "all deals" }).click();
  return page.getByTestId("all-deals");
};

const board = (
  data: object = {},
  dataProvider?: Parameters<typeof StoryWrapper>[0]["dataProvider"],
) => (
  <StoryWrapper
    dataProvider={dataProvider}
    data={
      {
        companies: [
          buildCompany({
            id: 1,
            name: "Acme",
            website: "https://www.acme.test",
          }),
        ],
        contacts: [],
        users: [],
        organizations: [],
        deals: [
          buildDeal({
            id: 1,
            name: "Existing deal",
            stage: "lead",
            company_id: 1,
          }),
        ],
        deal_notes: [],
        ...data,
      } as unknown as Data
    }
  >
    <ResourceContextProvider value="deals">
      <DealList />
    </ResourceContextProvider>
    <Probe />
    <AllDeals />
  </StoryWrapper>
);

/** Fires the drag events a browser fires when a mail row is dropped on `target`. */
const dropMail = (target: Element) => {
  const transfer = new DataTransfer();
  writeMailDrag(transfer, {
    v: 1,
    accountId: "acc",
    messages: [{ id: "m1", threadId: "t1", subject: "Quote for Friday" }],
  });
  for (const type of ["dragenter", "dragover", "drop"])
    target.dispatchEvent(
      new DragEvent(type, {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    );
};

const card = () => document.querySelector('[data-rfd-draggable-id="1"]')!;
const leadColumn = () =>
  document.querySelector('[data-rfd-droppable-id="lead"]')!;

const notes = async () => {
  await page.getByRole("button", { name: "probe" }).click();
  return page.getByTestId("probe");
};

describe("Mail dropped on the deals board", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("links the mail to the deal and adds a note without the body when it is dropped on a card", async () => {
    // Arrange
    const rows = stubMailApi();
    await render(board());
    await expect.element(page.getByText("Existing deal")).toBeVisible();

    // Act
    dropMail(card());

    // Assert
    await expect
      .element(page.getByText("Mail linked to the deal, note added"))
      .toBeVisible();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ message_id: "m1", entity_id: 1 });
    const shown = await notes();
    await expect
      .poll(() => shown.element().textContent ?? "")
      .toMatch(/Quote for Friday[\s\S]*2026-11-20[\s\S]*zoe@acme\.test/);
    expect(shown.element().textContent).not.toContain("SECRET BODY");
  });

  it("says the mail is already linked and adds nothing when the same mail is dropped on the same card again", async () => {
    // Arrange
    const rows = stubMailApi();
    await render(board());
    await expect.element(page.getByText("Existing deal")).toBeVisible();
    dropMail(card());
    await expect
      .element(page.getByText("Mail linked to the deal, note added"))
      .toBeVisible();

    // Act
    dropMail(card());

    // Assert
    await expect
      .element(page.getByText("This mail is already linked to this deal"))
      .toBeVisible();
    expect(rows).toHaveLength(1);
  });

  it("removes the link and the note when the user taps Annuler after a drop on a card", async () => {
    // Arrange
    const rows = stubMailApi();
    await render(board());
    await expect.element(page.getByText("Existing deal")).toBeVisible();
    dropMail(card());
    await expect
      .element(page.getByText("Mail linked to the deal, note added"))
      .toBeVisible();

    // Act
    await page.getByRole("button", { name: "Undo" }).click();

    // Assert
    await expect.poll(() => rows.length).toBe(0);
    await expect
      .poll(async () => (await notes()).element().textContent)
      .toBe("notes=;lead=Existing deal:0");
  });

  it("creates a deal named after the subject, with the sender and the company of the domain, at the top of the column it is dropped on", async () => {
    // Arrange
    stubMailApi();
    await render(board());
    await expect.element(page.getByText("Existing deal")).toBeVisible();

    // Act
    dropMail(leadColumn());

    // Assert
    await expect
      .element(page.getByText("Deal created from the mail"))
      .toBeVisible();
    const lead = page.getByRole("region", { name: "Piste" });
    await expect.element(lead.getByText("Quote for Friday")).toBeVisible();
    await expect.element(lead.getByText("Zoe Martin")).toBeVisible();
    await expect.element(lead.getByText("Acme").first()).toBeVisible();
    const names = Array.from(
      document.querySelectorAll(
        '[data-rfd-droppable-id="lead"] [data-rfd-draggable-id]',
      ),
    ).map((el) => el.textContent ?? "");
    expect(names[0]).toContain("Quote for Friday");
  });

  it("removes the deal and its link when the user taps Annuler after a drop on a column", async () => {
    // Arrange
    const rows = stubMailApi();
    await render(board());
    await expect.element(page.getByText("Existing deal")).toBeVisible();
    dropMail(leadColumn());
    await expect
      .element(page.getByText("Deal created from the mail"))
      .toBeVisible();
    expect(rows).toHaveLength(1);

    // Act
    await page.getByRole("button", { name: "Undo" }).click();

    // Assert
    await expect.poll(() => rows.length).toBe(0);
    await expect
      .element(page.getByText("Quote for Friday"))
      .not.toBeInTheDocument();
    await expect.element(page.getByText("Existing deal")).toBeVisible();
  });

  it("keeps the lead indexes dense from 0 with the new deal first after a column drop, and back to the original ones after Annuler", async () => {
    // Arrange
    stubMailApi();
    await render(
      board({
        deals: [
          buildDeal({ id: 1, name: "A", stage: "lead", index: 0 }),
          buildDeal({ id: 2, name: "B", stage: "lead", index: 1 }),
          buildDeal({ id: 3, name: "C", stage: "lead", index: 2 }),
        ],
      }),
    );
    await expect.element(page.getByText("C", { exact: true })).toBeVisible();
    const leadIndexes = async () =>
      ((await notes()).element().textContent ?? "").split(";lead=")[1];

    // Act
    dropMail(leadColumn());
    await expect
      .element(page.getByText("Deal created from the mail"))
      .toBeVisible();

    // Assert
    await expect.poll(leadIndexes).toBe("Quote for Friday:0,A:1,B:2,C:3");

    // Act
    await page.getByRole("button", { name: "Undo" }).click();

    // Assert
    await expect.poll(leadIndexes).toBe("A:0,B:1,C:2");
  });

  // Undos of one stage run one after the other, so two take longer than the default poll.
  const UNDO_POLL_MS = 15_000;
  const lead3 = [
    buildDeal({ id: 1, name: "A", stage: "lead", index: 0 }),
    buildDeal({ id: 2, name: "B", stage: "lead", index: 1 }),
    buildDeal({ id: 3, name: "C", stage: "lead", index: 2 }),
  ];
  const leadIndexes = async () =>
    ((await notes()).element().textContent ?? "").split(";lead=")[1];

  const twoDrops = async () => {
    stubMailApi();
    await render(board({ deals: lead3 }));
    await expect.element(page.getByText("C", { exact: true })).toBeVisible();
    dropMail(leadColumn());
    await expect.poll(leadIndexes).toBe("Quote for Friday:0,A:1,B:2,C:3");
    dropMail(leadColumn());
    await expect
      .poll(leadIndexes)
      .toBe("Quote for Friday:0,Quote for Friday:1,A:2,B:3,C:4");
  };

  it("keeps the stage dense when the older of two stacked drops is undone first", async () => {
    // Arrange
    await twoDrops();
    const undos = page.getByRole("button", { name: "Undo" });
    await expect.poll(() => undos.elements().length).toBe(2);

    // Act: toasts stack newest first, so the second-newest is the older drop
    await undos.nth(1).click();

    // Assert
    await expect.poll(leadIndexes).toBe("Quote for Friday:0,A:1,B:2,C:3");
  });

  it.each([
    ["newest first", 0],
    ["oldest first", 1],
  ])(
    "restores the original indexes when both stacked drops are undone, %s",
    async (_order, first) => {
      // Arrange
      await twoDrops();
      const undos = page.getByRole("button", { name: "Undo" });
      await expect.poll(() => undos.elements().length).toBe(2);

      // Act
      await undos.nth(first).click();
      await expect.poll(() => undos.elements().length).toBe(1);
      // A DOM click: the remaining toast is still sliding, which stalls a pointer click.
      (undos.nth(0).element() as HTMLElement).click();

      // Assert
      await expect
        .poll(leadIndexes, { timeout: UNDO_POLL_MS })
        .toBe("A:0,B:1,C:2");
    },
  );

  it.each([
    ["newest first", [0, 1]],
    ["oldest first", [1, 0]],
  ])(
    "restores dense original indexes when both stacked drops are undone back to back, %s",
    async (_order, order) => {
      // Arrange
      await twoDrops();
      const undos = page.getByRole("button", { name: "Undo" });
      await expect.poll(() => undos.elements().length).toBe(2);
      const buttons = undos.elements() as HTMLElement[];

      // Act: both clicks land before either undo has finished
      for (const i of order) buttons[i].click();

      // Assert
      await expect
        .poll(leadIndexes, {
          message: "lead indexes after both undos",
          timeout: UNDO_POLL_MS,
        })
        .toBe("A:0,B:1,C:2");
    },
  );

  it("removes the created card and shows the undo error when compaction fails during Annuler", async () => {
    // Arrange
    stubMailApi();
    const base = createDataProvider({
      db: createCrmDb(cloneDeep({ deals: lead3 }) as never),
      silent: true,
    });
    let failReads = false;
    let failedOnce = false;
    const failing = {
      ...base,
      getList: ((resource: string, params: object) => {
        const { pagination } = params as { pagination?: { perPage: number } };
        // Only the stage compaction reads a whole stage at once.
        if (
          failReads &&
          !failedOnce &&
          resource === "deals" &&
          pagination?.perPage === 1000
        ) {
          failedOnce = true;
          return Promise.reject(new Error("read failed"));
        }
        return base.getList(resource, params as never);
      }) as typeof base.getList,
    };
    await render(board({ deals: lead3 }, failing as never));
    await expect.element(page.getByText("C", { exact: true })).toBeVisible();
    dropMail(leadColumn());
    await expect.poll(leadIndexes).toBe("Quote for Friday:0,A:1,B:2,C:3");

    // Act
    failReads = true;
    await page.getByRole("button", { name: "Undo" }).click();

    // Assert
    await expect
      .element(page.getByText("The deal could not be undone"))
      .toBeVisible();
    await expect
      .element(page.getByText("Quote for Friday"))
      .not.toBeInTheDocument();
  });

  it("shows the error when the rollback of a failed drop fails too", async () => {
    // Arrange
    stubMailApi({ failLinkCreate: true });
    const base = createDataProvider({
      db: createCrmDb(cloneDeep({ deals: lead3 }) as never),
      silent: true,
    });
    const failing = {
      ...base,
      delete: ((resource: string, params: object) =>
        resource === "deals"
          ? Promise.reject(new Error("delete failed"))
          : base.delete(resource, params as never)) as typeof base.delete,
    };
    await render(board({ deals: lead3 }, failing as never));
    await expect.element(page.getByText("C", { exact: true })).toBeVisible();

    // Act
    dropMail(leadColumn());

    // Assert
    await expect
      .element(
        page.getByText("The deal could not be created. Try again in a moment."),
      )
      .toBeVisible();
    // The orphan deal the failed rollback left on the server is on the board too.
    await expect.element(page.getByText("Quote for Friday")).toBeVisible();
    await expect
      .poll(() => page.getByText("Quote for Friday").elements().length)
      .toBe(1);
    await expect
      .poll(async () => (await leadIndexes()).split(",").sort())
      .toContain("Quote for Friday:0");
  });

  it("leaves the stage dense with no new deal when a sibling update fails during the shift", async () => {
    // Arrange
    stubMailApi();
    const base = createDataProvider({
      db: createCrmDb(cloneDeep({ deals: lead3 }) as never),
      silent: true,
    });
    const failing = {
      ...base,
      update: ((resource: string, params: { id: number | string }) =>
        resource === "deals" && params.id === 2
          ? Promise.reject(new Error("update failed"))
          : base.update(resource, params as never)) as typeof base.update,
    };
    await render(board({ deals: lead3 }, failing as never));
    await expect.element(page.getByText("C", { exact: true })).toBeVisible();

    // Act
    dropMail(leadColumn());

    // Assert
    await expect
      .element(
        page.getByText("The deal could not be created. Try again in a moment."),
      )
      .toBeVisible();
    await expect.poll(leadIndexes).toBe("A:0,B:1,C:2");
  });

  it("leaves a sibling moved to another stage untouched when the drop is undone", async () => {
    // Arrange
    stubMailApi();
    await render(board({ deals: lead3 }));
    await expect.element(page.getByText("C", { exact: true })).toBeVisible();
    dropMail(leadColumn());
    await expect.poll(leadIndexes).toBe("Quote for Friday:0,A:1,B:2,C:3");
    await page.getByRole("button", { name: "move C" }).click();

    // Act
    await page.getByRole("button", { name: "Undo" }).click();

    // Assert
    await expect.poll(leadIndexes).toBe("A:0,B:1");
    await expect
      .poll(async () => (await allDeals()).element().textContent)
      .toBe("A:lead:0,B:lead:1,C:signed:0");
  });

  it("keeps the index of an archived deal of the stage when a mail is dropped on the column", async () => {
    // Arrange
    stubMailApi();
    await render(
      board({
        deals: [
          buildDeal({ id: 1, name: "A", stage: "lead", index: 0 }),
          buildDeal({
            id: 2,
            name: "Old",
            stage: "lead",
            index: 5,
            archived_at: "2026-01-01T00:00:00.000Z",
          }),
        ],
      }),
    );
    await expect.element(page.getByText("A", { exact: true })).toBeVisible();

    // Act
    dropMail(leadColumn());

    // Assert
    await expect.poll(leadIndexes).toBe("Quote for Friday:0,A:1,Old:5");

    // Act
    await page.getByRole("button", { name: "Undo" }).click();

    // Assert
    await expect.poll(leadIndexes).toBe("A:0,Old:5");
  });

  it("highlights the card while a mail is over it and ignores a drag that carries no mail", async () => {
    // Arrange
    stubMailApi();
    await render(board());
    await expect.element(page.getByText("Existing deal")).toBeVisible();
    const target = card();

    // Act
    const mailTransfer = new DataTransfer();
    writeMailDrag(mailTransfer, {
      v: 1,
      accountId: "acc",
      messages: [{ id: "m1", threadId: null, subject: "S" }],
    });
    target.dispatchEvent(
      new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        dataTransfer: mailTransfer,
      }),
    );
    const overWithMail = target.hasAttribute("data-mail-over");
    target.dispatchEvent(
      new DragEvent("dragleave", {
        bubbles: true,
        relatedTarget: document.body,
      }),
    );
    const plain = new DataTransfer();
    plain.setData("text/plain", "hello");
    target.dispatchEvent(
      new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        dataTransfer: plain,
      }),
    );

    // Assert
    expect(overWithMail).toBe(true);
    expect(target.hasAttribute("data-mail-over")).toBe(false);
  });
});
