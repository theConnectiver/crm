import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { useState } from "react";
import { page } from "vitest/browser";

import { createDataProvider } from "@/components/atomic-crm/providers/fakerest";
import { DEFAULT_USER } from "@/components/atomic-crm/providers/fakerest/authProvider";
import type { Db } from "@/components/atomic-crm/providers/fakerest/dataGenerator/types";
import type { Deal } from "@/components/atomic-crm/types";
import { createCrmDb, StoryWrapper } from "@/test/StoryWrapper";
import { ResourceDefinitionContextProvider, type DataProvider } from "ra-core";
import { DataImportButton } from "./DataImportButton";
import { ImportPage } from "../misc/ImportPage";
import { MAX_PREVIEW_BYTES } from "./previewFile";
import { DataImportProvider } from "./DataImportProvider";
import { AllResources, SingleResource } from "./DataImportButton.stories";
import type { ImportRow, ProcessImportBatch } from "./types";
import type { ImportableResourceName } from "./useImportableResources";
import { useCompanyImport } from "./useCompanyImport";
import { useDealImport } from "./useDealImport";

/**
 * An app that registers contacts and companies but no deals. Since the phone
 * and the desktop share one route set (UL0-2), every screen width registers
 * deals: this stands in for an Admin that does not.
 */
const WithoutDeals = ({ resource }: { resource?: ImportableResourceName }) => (
  <StoryWrapper>
    <ResourceDefinitionContextProvider
      definitions={{
        contacts: { name: "contacts" },
        companies: { name: "companies" },
      }}
    >
      <DataImportProvider>
        <DataImportButton resource={resource} />
      </DataImportProvider>
    </ResourceDefinitionContextProvider>
  </StoryWrapper>
);

const listAll = (dataProvider: DataProvider, resource: string) =>
  dataProvider.getList(resource, {
    filter: {},
    pagination: { page: 1, perPage: 25 },
    sort: { field: "id", order: "ASC" },
  });

/** Imports one batch on click, so a test controls when the import starts. */
const ImportHarness = ({
  rows,
  useImport,
}: {
  rows: ImportRow[];
  useImport: () => ProcessImportBatch;
}) => {
  const processBatch = useImport();
  const [status, setStatus] = useState("ready");
  return (
    <>
      <button
        onClick={() => {
          setStatus("running");
          processBatch(rows).then(
            () => setStatus("imported"),
            () => setStatus("failed"),
          );
        }}
      >
        run import
      </button>
      <span>{status}</span>
    </>
  );
};

/** Renders the harness on its own data provider, so each test owns its records. */
const renderImport = async (
  useImport: () => ProcessImportBatch,
  rows: ImportRow[],
  db?: Partial<Db>,
) => {
  const dataProvider = createDataProvider({
    db: createCrmDb(db),
    latency: 0,
    silent: true,
  });
  const screen = await render(
    <StoryWrapper dataProvider={dataProvider}>
      <ImportHarness useImport={useImport} rows={rows} />
    </StoryWrapper>,
  );
  return { dataProvider, screen };
};

/** A CSV file as the file input would hand it to the import page. */
const csvFile = (name: string, lines: string[]) =>
  new File([lines.join("\n")], name, { type: "text/csv" });

/** Drops a CSV on the import page and waits until its import button is enabled. */
const dropCsvOnPage = async (
  screen: Awaited<ReturnType<typeof render>>,
  file: File,
) => {
  await expect
    .poll(() => document.querySelector('input[type="file"]'))
    .toBeTruthy();
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  await page.elementLocator(input).upload(file);
  await expect
    .element(screen.getByRole("button", { name: /^import$/i }))
    .toBeEnabled();
};

/** Drops a CSV on the import page and starts the import with its button. */
const importCsvOnPage = async (
  screen: Awaited<ReturnType<typeof render>>,
  file: File,
) => {
  await dropCsvOnPage(screen, file);
  await screen.getByRole("button", { name: /^import$/i }).click();
};

describe("DataImportButton", () => {
  it("links to the single import page", async () => {
    const screen = await render(<AllResources />);

    await expect
      .element(screen.getByRole("link", { name: "Import data" }))
      .toHaveAttribute("href", "/import");
  });

  it.each(["contacts", "companies", "deals"] as const)(
    "links to the import page opened on %s",
    async (resource) => {
      const screen = await render(<SingleResource resource={resource} />);

      await expect
        .element(screen.getByRole("link", { name: "Import CSV" }))
        .toHaveAttribute("href", `/import?resource=${resource}`);
    },
  );

  it("imports companies, mapping sector labels and numeric columns", async () => {
    const { dataProvider, screen } = await renderImport(useCompanyImport, [
      {
        name: "Acme",
        sector: "Information Technology",
        size: 50,
        city: "New York",
        website: "https://acme.example",
      },
      { name: "Globex", sector: "Not a sector", size: null, city: null },
    ]);

    await screen.getByRole("button", { name: "run import" }).click();
    await expect.element(screen.getByText("imported")).toBeVisible();

    const { data: companies } = await listAll(dataProvider, "companies");
    expect(companies).toHaveLength(2);
    expect(companies[0]).toMatchObject({
      city: "New York",
      name: "Acme",
      sector: "information-technology",
      // 50 employees falls in the "50-249 employees" bucket
      size: 250,
      website: "https://acme.example",
    });
    // An unknown sector is dropped rather than stored as a free-text value
    expect(companies[1].sector).toBeUndefined();
    expect(companies[1].size).toBeUndefined();
  });

  it("coerces an arbitrary company size into a renderable bucket", async () => {
    const { dataProvider, screen } = await renderImport(useCompanyImport, [
      { name: "Acme", size: 42 },
    ]);

    await screen.getByRole("button", { name: "run import" }).click();
    await expect.element(screen.getByText("imported")).toBeVisible();

    const { data: companies } = await listAll(dataProvider, "companies");
    // 42 employees is not a bucket id; it belongs to "10-49 employees"
    expect(companies[0].size).toBe(50);
  });

  it("renders nothing when the running app registers no importable resource", async () => {
    const screen = await render(
      <StoryWrapper>
        <ResourceDefinitionContextProvider definitions={{}}>
          <DataImportProvider>
            <DataImportButton />
          </DataImportProvider>
        </ResourceDefinitionContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("link", { name: "Import data" }))
      .not.toBeInTheDocument();
  });

  it("renders nothing for a resource the running app does not register", async () => {
    const screen = await render(<WithoutDeals resource="deals" />);

    await expect
      .element(screen.getByRole("link", { name: "Import CSV" }))
      .not.toBeInTheDocument();
  });

  it("imports deals, reusing one company and defaulting a missing stage", async () => {
    const { dataProvider, screen } = await renderImport(useDealImport, [
      {
        name: "New website",
        company: "Acme",
        categories: "Website design; Copywriting",
        stage: "Proposal Sent",
        amount: "12000",
        expected_closing_date: "2026-09-30",
      },
      { name: "Print campaign", company: "Acme", stage: null },
    ]);

    await screen.getByRole("button", { name: "run import" }).click();
    await expect.element(screen.getByText("imported")).toBeVisible();

    const { data: companies } = await listAll(dataProvider, "companies");
    expect(companies).toHaveLength(1);
    expect(companies[0].name).toBe("Acme");

    const { data: deals } = await listAll(dataProvider, "deals");
    expect(deals).toHaveLength(2);
    expect(deals[0]).toMatchObject({
      amount: 12000,
      categories: ["website-design", "copywriting"],
      company_id: companies[0].id,
      name: "New website",
      stage: "proposal-sent",
    });
    expect(deals[0].expected_closing_date).toBe("2026-09-30");
    // Both rows name the same company, which is created once and shared
    expect(deals[1].company_id).toBe(companies[0].id);
    // stage is required, so an empty cell falls back to the first stage
    expect(deals[1].stage).toBe("opportunity");
  });

  it("imports a deal whose closing date the database would refuse, without that date", async () => {
    const { dataProvider, screen } = await renderImport(useDealImport, [
      { name: "Typo", expected_closing_date: "0226-09-30" },
    ]);

    await screen.getByRole("button", { name: "run import" }).click();
    await expect.element(screen.getByText("imported")).toBeVisible();

    const { data: deals } = await listAll(dataProvider, "deals");
    expect(deals).toHaveLength(1);
    expect(deals[0].name).toBe("Typo");
    expect(deals[0].expected_closing_date).toBeUndefined();
  });

  it("stores a day-first closing date on the day the CSV names", async () => {
    const { dataProvider, screen } = await renderImport(useDealImport, [
      { name: "French", expected_closing_date: "09/10/2026" },
    ]);

    await screen.getByRole("button", { name: "run import" }).click();
    await expect.element(screen.getByText("imported")).toBeVisible();

    const { data: deals } = await listAll(dataProvider, "deals");
    expect(deals[0].expected_closing_date).toBe("2026-10-09");
  });

  it("refuses a deal whose closing date is invalid instead of dropping the date", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const { dataProvider, screen } = await renderImport(useDealImport, [
      { name: "Bad date", expected_closing_date: "31/02/2026" },
    ]);

    await screen.getByRole("button", { name: "run import" }).click();
    await expect.poll(() => consoleError.mock.calls.length).toBeGreaterThan(0);

    const { data: deals } = await listAll(dataProvider, "deals");
    expect(deals).toHaveLength(0);
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to import a row",
      expect.objectContaining({
        column: "expected_closing_date",
        value: "31/02/2026",
        code: "invalid_date",
      }),
    );
    consoleError.mockRestore();
  });

  it("appends imported deals below the deals already in their stage", async () => {
    const { dataProvider, screen } = await renderImport(
      useDealImport,
      [
        { name: "First", stage: "Opportunity" },
        { name: "Second", stage: "Opportunity" },
        { name: "Other column", stage: "Proposal Sent" },
      ],
      {
        deals: [
          { id: 1, name: "Already there", stage: "opportunity", index: 0 },
        ] as Deal[],
      },
    );

    await screen.getByRole("button", { name: "run import" }).click();
    await expect.element(screen.getByText("imported")).toBeVisible();

    const { data: deals } = await listAll(dataProvider, "deals");
    // The Kanban board sorts a column on `index` and reorders it by shifting
    // the indexes around the drop target, so two deals of one stage sharing an
    // index cannot be dragged at all
    expect(
      deals.map(({ name, stage, index }) => ({ name, stage, index })),
    ).toEqual([
      { name: "Already there", stage: "opportunity", index: 0 },
      { name: "First", stage: "opportunity", index: 1 },
      { name: "Second", stage: "opportunity", index: 2 },
      { name: "Other column", stage: "proposal-sent", index: 0 },
    ]);
  });

  it("imports a deal from the import page, down to its owner", async () => {
    const dataProvider = createDataProvider({
      db: createCrmDb(),
      latency: 0,
      silent: true,
    });
    const screen = await render(
      <StoryWrapper
        dataProvider={dataProvider}
        initialEntries={["/import?resource=deals"]}
      >
        <ImportPage />
      </StoryWrapper>,
    );

    await importCsvOnPage(
      screen,
      csvFile("deals.csv", [
        "name,company,stage,amount,expected_closing_date",
        "New website,Acme,Proposal Sent,4500.50,2026-09-30",
      ]),
    );

    await expect.element(screen.getByText(/Import complete/)).toBeVisible();

    const { data: deals } = await listAll(dataProvider, "deals");
    expect(deals).toHaveLength(1);
    // The hooks are read through the import page rather than called directly, so
    // the wiring this feature adds is covered too — the owner in particular, which
    // the page is the only thing to bring in
    expect(deals[0]).toMatchObject({
      // A fractional amount would make the bigint column reject the row
      amount: 4501,
      sales_id: DEFAULT_USER.id,
      stage: "proposal-sent",
    });
    expect(deals[0].expected_closing_date).toBe("2026-09-30");
  });

  it("offers a deals CSV template named after the resource", async () => {
    const screen = await render(
      <StoryWrapper initialEntries={["/import?resource=deals"]}>
        <ImportPage />
      </StoryWrapper>,
    );

    await dropCsvOnPage(
      screen,
      csvFile("deals.csv", [
        "name,company,stage",
        "New website,Acme,Proposal Sent",
      ]),
    );

    await expect
      .element(screen.getByRole("link", { name: "Download a CSV template" }))
      .toHaveAttribute("download", "crm_deals_sample.csv");
  });

  it("explains in the import page that a dropped file is over the size limit", async () => {
    const screen = await render(
      <StoryWrapper initialEntries={["/import?resource=contacts"]}>
        <ImportPage />
      </StoryWrapper>,
    );
    await expect
      .poll(() => document.querySelector('input[type="file"]'))
      .toBeTruthy();
    const input =
      document.querySelector<HTMLInputElement>('input[type="file"]')!;

    await page.elementLocator(input).upload(
      new File([new Uint8Array(MAX_PREVIEW_BYTES + 1)], "huge.csv", {
        type: "text/csv",
      }),
    );

    await expect
      .element(
        screen.getByText(
          "This file is over 10 MB. Split it into smaller files.",
        ),
      )
      .toBeVisible();
  });

  it("lists only the resources the running app registers in the import page", async () => {
    const screen = await render(
      <StoryWrapper>
        <ResourceDefinitionContextProvider
          definitions={{
            contacts: { name: "contacts" },
            companies: { name: "companies" },
          }}
        >
          <DataImportProvider>
            <ImportPage />
          </DataImportProvider>
        </ResourceDefinitionContextProvider>
      </StoryWrapper>,
    );

    await dropCsvOnPage(
      screen,
      csvFile("contacts.csv", ["first_name,last_name", "Ada,Lovelace"]),
    );
    await screen.getByLabelText("CSV file data").click();

    await expect
      .element(screen.getByRole("option", { name: "Contacts" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("option", { name: "Companies" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("option", { name: "Deals" }))
      .not.toBeInTheDocument();
  });

  it("keeps the leading zero of the text columns of a company CSV", async () => {
    const dataProvider = createDataProvider({
      db: createCrmDb(),
      latency: 0,
      silent: true,
    });
    const screen = await render(
      <StoryWrapper
        dataProvider={dataProvider}
        initialEntries={["/import?resource=companies"]}
      >
        <ImportPage />
      </StoryWrapper>,
    );

    await importCsvOnPage(
      screen,
      csvFile("companies.csv", [
        "name,zipcode,phone_number,tax_identifier",
        "Acme,02134,0155123456,0123456789",
      ]),
    );

    await expect.element(screen.getByText(/Import complete/)).toBeVisible();

    const { data: companies } = await listAll(dataProvider, "companies");
    expect(companies[0]).toMatchObject({
      phone_number: "0155123456",
      tax_identifier: "0123456789",
      zipcode: "02134",
    });
  });

  it("keeps the leading zero of the phone columns of a contact CSV", async () => {
    const dataProvider = createDataProvider({
      db: createCrmDb(),
      latency: 0,
      silent: true,
    });
    const screen = await render(
      <StoryWrapper
        dataProvider={dataProvider}
        initialEntries={["/import?resource=contacts"]}
      >
        <ImportPage />
      </StoryWrapper>,
    );

    await importCsvOnPage(
      screen,
      csvFile("contacts.csv", [
        "first_name,last_name,phone_work,phone_home,phone_other",
        "Jane,Doe,0155123456,0033123456,0987654321",
      ]),
    );

    await expect.element(screen.getByText(/Import complete/)).toBeVisible();

    const { data: contacts } = await listAll(dataProvider, "contacts");
    // Stored as numbers, these would lose their leading zero and stop matching
    // the `{ number: string }` the column declares
    expect(contacts[0].phone_jsonb).toEqual([
      { number: "0155123456", type: "Work" },
      { number: "0033123456", type: "Home" },
      { number: "0987654321", type: "Other" },
    ]);
  });

  it("reports as errors only the rows the backend refused", async () => {
    const dataProvider = createDataProvider({
      db: createCrmDb(),
      latency: 0,
      silent: true,
    });
    const screen = await render(
      <StoryWrapper
        initialEntries={["/import?resource=companies"]}
        dataProvider={{
          ...dataProvider,
          // `name` is NOT NULL in the database
          create: (resource, params) =>
            resource === "companies" && params.data.name === undefined
              ? Promise.reject(new Error("null value in column name"))
              : dataProvider.create(resource, params),
        }}
      >
        <ImportPage />
      </StoryWrapper>,
    );

    await importCsvOnPage(
      screen,
      csvFile("companies.csv", [
        "name,city",
        "Acme,New York",
        ",Boston",
        "Globex,Paris",
      ]),
    );

    // A rejected row used to fail the accounting of its whole batch, so users
    // re-imported a file whose records had in fact been created
    await expect
      .element(
        screen.getByText("Import complete. Imported 2 records, with 1 errors"),
      )
      .toBeVisible();

    const { data: companies } = await listAll(dataProvider, "companies");
    expect(companies.map(({ name }) => name)).toEqual(["Acme", "Globex"]);
  });
});
