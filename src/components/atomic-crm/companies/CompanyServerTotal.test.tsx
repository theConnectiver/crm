import { render } from "vitest-browser-react";
import { ResourceContextProvider } from "ra-core";

import { createDataProvider } from "../providers/fakerest";
import { buildCompany, createCrmDb, StoryWrapper } from "@/test/StoryWrapper";
import { CompanyList } from "./CompanyList";

describe("CompanyList server total", () => {
  it("shows the server total in the title when the page holds fewer companies", async () => {
    const base = createDataProvider({
      db: createCrmDb({
        companies: [
          buildCompany({ id: 1, name: "Acme" }),
          buildCompany({ id: 2, name: "Globex" }),
        ],
      }),
      silent: true,
      latency: 0,
    });
    const dataProvider = {
      ...base,
      getList: async (r: string, p: Parameters<typeof base.getList>[1]) => ({
        ...(await base.getList(r, p)),
        total: r === "companies" ? 1234 : 0,
      }),
    };

    const screen = await render(
      <StoryWrapper dataProvider={dataProvider}>
        <ResourceContextProvider value="companies">
          <CompanyList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await expect
      .poll(
        () => screen.getByRole("heading", { level: 1 }).element().textContent,
      )
      .toMatch(/1234/);
  });
});
