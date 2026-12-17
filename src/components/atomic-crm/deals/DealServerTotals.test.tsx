import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";
import cloneDeep from "lodash/cloneDeep";

import { createDataProvider } from "../providers/fakerest";
import {
  buildCompany,
  buildDeal,
  createCrmDb,
  StoryWrapper,
} from "@/test/StoryWrapper";
import type { Deal } from "../types";
import DealList from "./DealList";

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const stubPipeline = () => {
  const realFetch = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.includes("/api/meta/pipelines"))
        return Promise.resolve(jsonResponse([{ id: 1, key: "sales" }]));
      if (url.includes("/api/meta/stages"))
        return Promise.resolve(
          jsonResponse([
            { key: "lead", label: "Piste", id: 1, pipeline_id: 1, position: 0 },
          ]),
        );
      return realFetch(input, init);
    },
  );
};

// A provider whose server holds `extra` more rows than the page it returns.
const renderBoard = async (
  deals: Deal[],
  inflate: (filter: Record<string, unknown>) => number,
) => {
  const base = createDataProvider({
    db: createCrmDb(cloneDeep({ companies: [buildCompany()], deals })),
    silent: true,
    latency: 0,
  });
  const dataProvider = {
    ...base,
    getList: async (
      resource: string,
      params: Parameters<typeof base.getList>[1],
    ) => {
      // FakeRest has no "is not null" operator: serve the archived rows here.
      const isArchivedQuery =
        (params.filter as Record<string, unknown>)["archived_at@is"] ===
        "notnull";
      const archived = deals.filter((d) => d.archived_at);
      const result = isArchivedQuery
        ? { data: archived, total: archived.length }
        : await base.getList(resource, params);
      return resource === "deals"
        ? {
            ...result,
            total: result.total! + inflate(params.filter as never),
          }
        : result;
    },
  };
  return render(
    <StoryWrapper dataProvider={dataProvider}>
      <ResourceContextProvider value="deals">
        <DealList />
      </ResourceContextProvider>
    </StoryWrapper>,
  );
};

describe("Deal screens show server totals", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });
  beforeEach(stubPipeline);
  afterEach(() => vi.unstubAllGlobals());

  it("shows the server total of the pipeline in the title, not the 25 loaded deals", async () => {
    const deals = [buildDeal({ id: 1, stage: "lead", name: "Alpha" })];
    const screen = await renderBoard(deals, (f) =>
      f["archived_at@is"] === null && f.stage === undefined ? 1500 : 0,
    );

    await expect
      .poll(
        () => screen.getByRole("heading", { level: 1 }).element().textContent,
      )
      .toMatch(/1501/);
  });

  it("counts the stray deals of the first column by their server total", async () => {
    const deals = [
      buildDeal({ id: 1, stage: "lead", name: "Alpha" }),
      buildDeal({ id: 2, stage: "elsewhere", name: "Stray" }),
    ];
    const screen = await renderBoard(deals, (f) =>
      "stage@nin" in f ? 2000 : 0,
    );

    const header = screen.getByRole("region", { name: "Piste" });
    await expect.poll(() => header.element().textContent).toMatch(/2002/);
  });

  it("says how many archived deals exist when the dialog lists only a page of them", async () => {
    const deals = [
      buildDeal({ id: 1, stage: "lead", name: "Alpha" }),
      buildDeal({
        id: 2,
        stage: "lead",
        name: "Old",
        archived_at: "2026-01-01T10:00:00Z",
      }),
    ];
    const screen = await renderBoard(deals, (f) =>
      f["archived_at@is"] === "notnull" ? 1199 : 0,
    );

    await screen.getByRole("button", { name: /archived/i }).click();

    await expect
      .element(screen.getByText("Showing 1 of 1200"))
      .toBeInTheDocument();
  });
});
