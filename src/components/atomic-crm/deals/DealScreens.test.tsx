import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import {
  I18nContextProvider,
  ListBase,
  ResourceContextProvider,
} from "ra-core";

import {
  buildCompany,
  buildContact,
  buildDeal,
  StoryWrapper,
} from "@/test/StoryWrapper";

type Data = Parameters<typeof StoryWrapper>[0]["data"];
import { i18nProvider } from "../providers/commons/i18nProvider";
import DealList from "./DealList";
import { DealCreate } from "./DealCreate";
import { DealEdit } from "./DealEdit";
import { DealShow } from "./DealShow";

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

// The pipeline definition the server would send for /api/meta/*.
const stubPipeline = (stages: { key: string; label: string }[]) => {
  const realFetch = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.includes("/api/meta/pipelines"))
        return Promise.resolve(jsonResponse([{ id: 1, key: "sales" }]));
      if (url.includes("/api/meta/stages"))
        return Promise.resolve(
          jsonResponse(
            stages.map((stage, position) => ({
              ...stage,
              id: position + 1,
              pipeline_id: 1,
              position,
            })),
          ),
        );
      return realFetch(input, init);
    },
  );
};

const board = (props: { french?: boolean; data?: object } = {}) => (
  <StoryWrapper
    data={
      {
        companies: [buildCompany({ id: 1, name: "Acme" })],
        users: [],
        organizations: [],
        deals: [
          buildDeal({ id: 1, name: "Alpha", stage: "lead" }),
          buildDeal({ id: 2, index: 1, name: "Bravo", stage: "signed" }),
        ],
        ...props.data,
      } as unknown as Data
    }
  >
    <ResourceContextProvider value="deals">
      {props.french ? (
        <I18nContextProvider value={i18nProvider}>
          <DealList />
        </I18nContextProvider>
      ) : (
        <DealList />
      )}
    </ResourceContextProvider>
  </StoryWrapper>
);

const createForm = (dataProvider: object = {}, french = false) => (
  <StoryWrapper
    data={
      {
        companies: [buildCompany({ id: 1, name: "Acme" })],
        users: [],
        organizations: [],
      } as unknown as Data
    }
    dataProvider={dataProvider}
  >
    <ResourceContextProvider value="deals">
      <ListBase>
        {french ? (
          <I18nContextProvider value={i18nProvider}>
            <DealCreate open />
          </I18nContextProvider>
        ) : (
          <DealCreate open />
        )}
      </ListBase>
    </ResourceContextProvider>
  </StoryWrapper>
);

describe("Deals board", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds one column per stage of the pipeline definition and files each deal under its stage", async () => {
    stubPipeline([
      { key: "lead", label: "Piste" },
      { key: "signed", label: "Signée" },
      { key: "custom_stage", label: "Étape ajoutée" },
    ]);

    const screen = await render(board());

    await expect
      .element(screen.getByRole("region", { name: "Piste" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("region", { name: "Étape ajoutée" }))
      .toBeVisible();
    await expect
      .element(
        screen.getByRole("region", { name: "Signée" }).getByText("Bravo"),
      )
      .toBeVisible();
    await expect
      .element(screen.getByRole("region", { name: "Piste" }).getByText("Alpha"))
      .toBeVisible();
  });

  it("falls back to the built-in stages, named in French, when no pipeline is defined", async () => {
    stubPipeline([]);
    const screen = await render(
      board({
        french: true,
        data: {
          deals: [buildDeal({ id: 1, name: "Alpha", stage: "won" })],
        },
      }),
    );

    await expect
      .element(screen.getByRole("region", { name: "Opportunité" }))
      .toBeVisible();
    await expect
      .element(
        screen.getByRole("region", { name: "Gagnée" }).getByText("Alpha"),
      )
      .toBeVisible();
    expect(document.body.textContent).not.toContain("Opportunity");
  });

  it("moves a deal to the next stage with the keyboard and keeps it there after the list reloads", async () => {
    stubPipeline([
      { key: "lead", label: "Piste" },
      { key: "signed", label: "Signée" },
    ]);
    const screen = await render(board());
    const alpha = screen
      .getByRole("region", { name: "Piste" })
      .getByText("Alpha");
    await expect.element(alpha).toBeVisible();

    (alpha.element().closest("[data-rfd-draggable-id]") as HTMLElement).focus();
    await userEvent.keyboard(" ");
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.keyboard(" ");

    await expect
      .element(
        screen.getByRole("region", { name: "Signée" }).getByText("Alpha"),
      )
      .toBeVisible();
    await expect
      .element(screen.getByRole("region", { name: "Piste" }).getByText("Alpha"))
      .not.toBeInTheDocument();
  });

  it("announces a keyboard move in French with the deal and stage names, never raw identifiers", async () => {
    stubPipeline([
      { key: "lead", label: "Piste" },
      { key: "signed", label: "Signée" },
    ]);
    const screen = await render(board({ french: true }));
    const alpha = screen
      .getByRole("region", { name: "Piste" })
      .getByText("Alpha");
    await expect.element(alpha).toBeVisible();
    const liveText = () =>
      [...document.querySelectorAll('[id^="rfd-announcement"], [aria-live]')]
        .map((el) => el.textContent)
        .join(" ");

    (alpha.element().closest("[data-rfd-draggable-id]") as HTMLElement).focus();
    await userEvent.keyboard(" ");
    await expect.poll(liveText).toContain("Affaire Alpha saisie");
    await userEvent.keyboard("{ArrowRight}");
    await expect
      .poll(liveText)
      .toContain("Affaire Alpha : étape Signée, position 1.");
    await userEvent.keyboard(" ");
    await expect
      .poll(liveText)
      .toContain("Affaire Alpha déplacée vers l'étape Signée, position 1.");
    expect(liveText()).not.toMatch(/You have|list lead|list signed/);
  });

  it("names each column heading with a separator before the count, and announces the result count", async () => {
    stubPipeline([
      { key: "lead", label: "Piste" },
      { key: "signed", label: "Signée" },
    ]);
    const screen = await render(board({ french: true }));

    await expect
      .element(
        screen.getByRole("heading", { name: /^Piste\s*,\s*1$/, level: 2 }),
      )
      .toBeVisible();
    await expect
      .element(
        screen.getByRole("heading", { name: /^Affaires\s*,\s*2$/, level: 1 }),
      )
      .toBeVisible();
    await expect
      .element(screen.getByRole("status").first())
      .toHaveTextContent("2 affaires");
  });

  it("wraps long deal names, companies and stage names instead of cutting them", async () => {
    stubPipeline([{ key: "lead", label: "Proposition envoyée au client" }]);
    await page.viewport(768, 900);
    const longName = "Contrat de maintenance annuelle des serveurs";
    const screen = await render(
      board({
        french: true,
        data: {
          companies: [
            buildCompany({
              id: 1,
              name: "Entreprise au nom particulièrement long",
            }),
          ],
          deals: [buildDeal({ id: 1, name: longName, stage: "lead" })],
        },
      }),
    );
    await expect.element(screen.getByText(longName)).toBeVisible();

    const clipped = [
      screen.getByText(longName).element(),
      screen.getByText("Proposition envoyée au client").element(),
    ].filter((el) => el.scrollWidth > el.clientWidth + 1);
    expect(clipped).toEqual([]);
    for (const el of [
      screen.getByText(longName).element(),
      screen.getByText("Proposition envoyée au client").element(),
    ]) {
      expect(getComputedStyle(el).textOverflow).not.toBe("ellipsis");
    }
    await page.viewport(1440, 900);
  });

  it.each([390, 360])(
    "keeps long deal names and companies inside a %i px phone screen",
    async (width) => {
      stubPipeline([{ key: "lead", label: "Piste" }]);
      await page.viewport(width, 844);
      // Unbroken tokens: only overflow-wrap keeps them inside the phone screen.
      const longName =
        "PlateformeEcommerceAvecUnIntituleTresLongSansEspaceDuTout";
      const longCompany =
        "BoulangerieDupontEtFilsSocieteAResponsabiliteLimitee";
      const screen = await render(
        board({
          french: true,
          data: {
            companies: [buildCompany({ id: 1, name: longCompany })],
            deals: [buildDeal({ id: 1, name: longName, stage: "lead" })],
          },
        }),
      );
      await expect.element(screen.getByText(longName)).toBeVisible();

      const nameEl = screen.getByText(longName).element();
      const column = screen.getByRole("region", { name: "Piste" });
      await expect.element(column.getByText(longCompany)).toBeVisible();
      const companyEl = column.getByText(longCompany).element();
      // The rendered text (not the box, which a flex child can keep narrow)
      // must stay on the screen: measure where the glyphs actually end.
      for (const el of [nameEl, companyEl]) {
        const text = document.createRange();
        text.selectNodeContents(el);
        const glyphs = text.getBoundingClientRect();
        expect(glyphs.left).toBeGreaterThanOrEqual(0);
        expect(glyphs.right).toBeLessThanOrEqual(width);
      }
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      await page.viewport(1440, 900);
    },
  );

  it("titles the create dialog Nouvelle affaire", async () => {
    stubPipeline([]);
    const screen = await render(createForm({}, true));

    await expect
      .element(screen.getByRole("heading", { name: "Nouvelle affaire" }))
      .toBeVisible();
  });

  it("moves a deal from the stage menu of its card and shows it in the target stage tab, as on a phone", async () => {
    // Arrange
    stubPipeline([
      { key: "lead", label: "Piste" },
      { key: "signed", label: "Signée" },
    ]);
    await page.viewport(390, 844);
    const screen = await render(board());
    await expect
      .element(screen.getByRole("region", { name: "Piste" }).getByText("Alpha"))
      .toBeVisible();

    // Act
    await screen
      .getByRole("combobox", { name: "Move Alpha to stage" })
      .selectOptions("signed");

    // Assert
    await expect
      .element(screen.getByRole("region", { name: "Piste" }).getByText("Alpha"))
      .not.toBeInTheDocument();
    await screen.getByRole("tab", { name: /^Signée\W*2$/ }).click();
    await expect
      .element(
        screen.getByRole("region", { name: "Signée" }).getByText("Alpha"),
      )
      .toBeVisible();
    await page.viewport(1440, 900);
  });

  it("tells where a moved deal went in French and puts it back when Annuler is pressed", async () => {
    // Arrange
    stubPipeline([
      { key: "lead", label: "Piste" },
      { key: "signed", label: "Signée" },
    ]);
    await page.viewport(390, 844);
    const screen = await render(board({ french: true }));
    const piste = screen.getByRole("region", { name: "Piste" });
    await expect.element(piste.getByText("Alpha")).toBeVisible();

    // Act
    await screen
      .getByRole("combobox", { name: /Déplacer .*Alpha.* vers l'étape/ })
      .selectOptions("signed");

    // Assert
    // The board follows the deal to its new stage.
    await expect
      .element(
        screen.getByRole("region", { name: "Signée" }).getByText("Alpha"),
      )
      .toBeVisible();
    await expect
      .element(page.getByText(/Affaire .*Alpha.* déplacée vers l'étape Signée/))
      .toBeVisible();

    await page.getByRole("button", { name: "Annuler" }).click();

    await expect.element(piste.getByText("Alpha")).toBeVisible();
    await page.viewport(1440, 900);
  });

  it("keeps the phone board short: one 44 px stage control per row, and a 44 px clear-search button", async () => {
    stubPipeline([
      { key: "lead", label: "Piste" },
      { key: "signed", label: "Signée" },
    ]);
    await page.viewport(390, 844);
    const screen = await render(board());
    await expect
      .element(screen.getByRole("region", { name: "Piste" }).getByText("Alpha"))
      .toBeVisible();

    const rowControl = screen
      .getByRole("combobox", { name: "Move Alpha to stage" })
      .element()
      .getBoundingClientRect();
    expect(rowControl.width).toBeGreaterThanOrEqual(43.5);
    expect(rowControl.width).toBeLessThan(60);
    expect(rowControl.height).toBeGreaterThanOrEqual(43.5);

    await screen.getByRole("textbox", { name: /search/i }).fill("Alp");
    const clear = screen
      .getByRole("button", { name: /clear search/i })
      .element()
      .getBoundingClientRect();
    expect(clear.width).toBeGreaterThanOrEqual(43.5);
    expect(clear.height).toBeGreaterThanOrEqual(43.5);
    await page.viewport(1440, 900);
  });

  it("carries the focus outline on the field container, not on the input", async () => {
    stubPipeline([]);
    const screen = await render(createForm());

    await screen.getByLabelText(/^Name/).click();

    const field = document.querySelector<HTMLElement>('[data-field="name"]')!;
    const input = field.querySelector("input")!;
    expect(getComputedStyle(field).outlineWidth).toBe("2px");
    expect(getComputedStyle(field).outlineStyle).not.toBe("none");
    expect(getComputedStyle(input).outlineWidth).toBe("0px");
  });

  it("draws the contacts and categories fields as one surface, like the other fields", async () => {
    stubPipeline([]);
    await page.viewport(360, 780);
    await render(createForm());
    await expect
      .poll(() => document.querySelector('[data-field="contact_ids"]'))
      .not.toBeNull();

    const isFrame = (el: Element) => {
      const style = getComputedStyle(el);
      return (
        ["top", "right", "bottom", "left"].every(
          (side) =>
            parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0,
        ) || style.boxShadow !== "none"
      );
    };
    const name = document.querySelector<HTMLElement>('[data-field="name"]')!;
    for (const field of ["contact_ids", "categories"]) {
      const surface = document.querySelector<HTMLElement>(
        `[data-field="${field}"]`,
      )!;
      // One bordered surface, aligned with the Name field, with nothing framed inside.
      expect(isFrame(surface)).toBe(true);
      expect(surface.getBoundingClientRect().left).toBe(
        name.getBoundingClientRect().left,
      );
      expect(surface.getBoundingClientRect().width).toBe(
        name.getBoundingClientRect().width,
      );
      expect([...surface.querySelectorAll("*")].filter(isFrame)).toEqual([]);
      // A chevron, as on the Company field, and a touch sized control (the
      // dialog opens at 95% scale, hence the tolerance).
      expect(surface.querySelector("svg")).not.toBeNull();
      // Polled: the dialog scales up from 95% while it opens, so the first
      // measure can be a few tenths of a pixel short on a loaded machine.
      await expect
        .poll(
          () => surface.querySelector("button")!.getBoundingClientRect().height,
        )
        .toBeGreaterThanOrEqual(43.5);
    }
    await page.viewport(1440, 900);
  });

  it("carries the focus outline of the contacts field on its container, not on the button", async () => {
    stubPipeline([]);
    const screen = await render(createForm());

    await expect
      .element(screen.getByRole("combobox", { name: /contacts/i }))
      .toBeVisible();

    const field = document.querySelector<HTMLElement>(
      '[data-field="contact_ids"]',
    )!;
    const button = field.querySelector("button")!;
    button.focus();
    expect(button.matches(":focus")).toBe(true);
    expect(getComputedStyle(field).outlineWidth).toBe("2px");
    expect(getComputedStyle(button).outlineWidth).toBe("0px");
  });

  it("types the closing date as jj/mm/aaaa and sends the ISO date the server stores", async () => {
    stubPipeline([]);
    const create = vi
      .fn()
      .mockImplementation((_resource, { data }) =>
        Promise.resolve({ data: { id: 9, ...data } }),
      );
    const screen = await render(createForm({ create }, true));

    const date = screen.getByLabelText(/^Date de clôture prévue/);
    await expect.element(date).toHaveAttribute("placeholder", "jj/mm/aaaa");
    await expect.element(date).toHaveAttribute("type", "text");
    await screen.getByLabelText(/^Nom/).fill("Nova");
    await screen.getByRole("combobox", { name: /entreprise/i }).click();
    await screen.getByRole("option", { name: /Acme/ }).click();
    await date.fill("31/02/2030");
    await page.getByRole("button", { name: /^enregistrer$/i }).click();
    await expect.element(screen.getByText("Date invalide")).toBeVisible();
    expect(create).not.toHaveBeenCalled();

    await date.fill("05/03/2030");
    await page.getByRole("button", { name: /^enregistrer$/i }).click();

    await expect.poll(() => create.mock.calls.length).toBe(1);
    expect(create.mock.calls[0][1].data.expected_closing_date).toBe(
      "2030-03-05",
    );
  });

  it("closes the create dialog as soon as the deal is saved, and never again after the reindexing of the stage", async () => {
    stubPipeline([]);
    let release: () => void = () => {};
    const reindexing = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reindexed = vi.fn();
    const update = vi.fn().mockImplementation((_resource, { id, data }) =>
      reindexing.then(() => {
        reindexed();
        return { data: { id, ...data } };
      }),
    );
    const create = vi
      .fn()
      .mockImplementation((_resource, { data }) =>
        Promise.resolve({ data: { id: 9, ...data } }),
      );
    // The real route: the create dialog opens over the board.
    const screen = await render(
      <StoryWrapper
        initialEntries={["/deals/create"]}
        data={
          {
            companies: [buildCompany({ id: 1, name: "Acme" })],
            users: [],
            organizations: [],
            deals: [
              // The deal the mocked create "saves" (id 9): the reindex reads it.
              buildDeal({
                id: 9,
                name: "Nova",
                stage: "opportunity",
                index: 0,
              }),
              buildDeal({
                id: 5,
                name: "Alpha",
                stage: "opportunity",
                index: 0,
              }),
            ],
          } as unknown as Data
        }
        dataProvider={{ create, update }}
      >
        {null}
      </StoryWrapper>,
    );

    await screen.getByLabelText(/^Name/).fill("Nova");
    await screen.getByRole("combobox", { name: /company/i }).click();
    await screen.getByRole("option", { name: /Acme/ }).click();
    await page.getByRole("button", { name: /^save$/i }).click();

    // the deal is saved and the dialog is closed while the reindexing is pending
    await expect.poll(() => update.mock.calls.length).toBe(1);
    await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();

    // the user opens a record meanwhile; the end of the reindexing must not close it
    await screen.getByText("Alpha").click();
    await expect.element(screen.getByRole("dialog")).toBeVisible();
    release();
    await expect.poll(() => reindexed.mock.calls.length).toBe(1);
    await expect.element(screen.getByRole("dialog")).toBeVisible();
    await expect
      .element(
        screen.getByRole("dialog").getByRole("heading", { name: "Alpha" }),
      )
      .toBeVisible();
  });

  it("tells the user when the reindexing of the stage fails, and keeps the order of the cards", async () => {
    stubPipeline([]);
    const update = vi.fn().mockRejectedValue(new Error("network down"));
    const create = vi
      .fn()
      .mockImplementation((_resource, { data }) =>
        Promise.resolve({ data: { id: 9, ...data } }),
      );
    const screen = await render(
      <StoryWrapper
        initialEntries={["/deals/create"]}
        data={
          {
            companies: [buildCompany({ id: 1, name: "Acme" })],
            users: [],
            organizations: [],
            deals: [
              // The deal the mocked create "saves" (id 9): the reindex reads it.
              buildDeal({
                id: 9,
                name: "Nova",
                stage: "opportunity",
                index: 0,
              }),
              buildDeal({
                id: 5,
                name: "Alpha",
                stage: "opportunity",
                index: 0,
              }),
              buildDeal({
                id: 6,
                name: "Beta",
                stage: "opportunity",
                index: 1,
              }),
            ],
          } as unknown as Data
        }
        dataProvider={{ create, update }}
      >
        {null}
      </StoryWrapper>,
    );

    await screen.getByLabelText(/^Name/).fill("Nova");
    await screen.getByRole("combobox", { name: /company/i }).click();
    await screen.getByRole("option", { name: /Acme/ }).click();
    await page.getByRole("button", { name: /^save$/i }).click();

    await expect
      .element(
        screen.getByText(
          /the order of the deals in its stage could not be updated/,
        ),
      )
      .toBeVisible();
    expect(update).toHaveBeenCalled();
    // the dialog is closed and the cards are still in their order
    await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
    const alpha = screen.getByText("Alpha").element();
    const beta = screen.getByText("Beta").element();
    expect(
      alpha.compareDocumentPosition(beta) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("creates a deal in the first stage, owned through the owner field and never through sales_id", async () => {
    stubPipeline([]);
    const create = vi
      .fn()
      .mockImplementation((_resource, { data }) =>
        Promise.resolve({ data: { id: 9, ...data } }),
      );
    const screen = await render(createForm({ create }));

    await screen.getByLabelText(/^Name/).fill("Nova");
    await screen.getByRole("combobox", { name: /company/i }).click();
    await screen.getByRole("option", { name: /Acme/ }).click();
    await page.getByRole("button", { name: /^save$/i }).click();

    await expect.poll(() => create.mock.calls.length).toBe(1);
    const sent = create.mock.calls[0][1].data;
    expect(sent).toMatchObject({ name: "Nova", stage: "opportunity" });
    expect(sent).not.toHaveProperty("sales_id");
  });
});

describe("Deal record", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the stage, the date and the amount in French", async () => {
    stubPipeline([]);
    const screen = await render(
      <StoryWrapper
        data={
          {
            companies: [buildCompany()],
            users: [],
            organizations: [],
            deals: [
              buildDeal({
                stage: "proposal-sent",
                expected_closing_date: "2030-03-05",
                amount: 12000,
              }),
            ],
          } as unknown as Data
        }
      >
        <ResourceContextProvider value="deals">
          <I18nContextProvider value={i18nProvider}>
            <DealShow open id="1" />
          </I18nContextProvider>
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await expect.element(screen.getByText("Proposition envoyée")).toBeVisible();
    await expect.element(screen.getByText("5 mars 2030")).toBeVisible();
    expect(document.body.textContent).not.toContain("Proposal Sent");
  });

  it("puts Delete after the back link on the edit sheet", async () => {
    stubPipeline([]);
    await render(
      <StoryWrapper
        data={
          {
            companies: [buildCompany()],
            users: [],
            organizations: [],
            deals: [buildDeal()],
          } as unknown as Data
        }
      >
        <ResourceContextProvider value="deals">
          <I18nContextProvider value={i18nProvider}>
            <DealEdit open id="1" />
          </I18nContextProvider>
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await expect
      .poll(() => document.querySelector("[data-action=trash]"))
      .not.toBeNull();
    const back = document.querySelector("[data-action=backToRecord]")!;
    const trash = document.querySelector("[data-action=trash]")!;
    expect(
      back.compareDocumentPosition(trash) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe("Deal record on a phone", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    page.viewport(1440, 900);
  });

  it("gives the contact links of the record a 44 px target", async () => {
    stubPipeline([]);
    await page.viewport(390, 844);
    await render(
      <StoryWrapper
        data={
          {
            companies: [buildCompany()],
            contacts: [buildContact({ id: 1 })],
            users: [],
            organizations: [],
            deals: [buildDeal({ contact_ids: [1] })],
          } as unknown as Data
        }
      >
        <ResourceContextProvider value="deals">
          <DealShow open id="1" />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    const link = page.getByRole("link", { name: "Ada Lovelace" });
    await expect.element(link).toBeVisible();
    await expect
      .poll(() => link.element().getBoundingClientRect().height)
      .toBeGreaterThanOrEqual(43.5);
  });
});
