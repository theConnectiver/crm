import {
  ListBase,
  RecordContextProvider,
  ResourceContextProvider,
} from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import {
  buildCompany,
  buildContact,
  buildDeal,
  StoryWrapper,
} from "@/test/StoryWrapper";
import { CompanyContactsMobile } from "./CompanyContactsMobile";
import { CompanyShow } from "./CompanyShow";
import { CompanyTable } from "./CompanyTable";

vi.mock("../providers/http/httpClient", () => ({
  createHttpClient: () => ({ request: vi.fn() }),
}));

// A provider that fails on `resource` until `recover()` is called, then answers with `rows`.
const flakyProvider = (resource: string, rows: unknown[]) => {
  let isFailing = true;
  const answer = async (name: string) => {
    if (name === resource && isFailing) throw new Error("Server down");
    const data = name === resource ? rows : [];
    return { data, total: data.length } as never;
  };
  return {
    recover: () => {
      isFailing = false;
    },
    dataProvider: {
      getList: (name: string) => answer(name),
      getManyReference: (name: string) => answer(name),
    },
  };
};

const retryAndExpect = async (
  screen: Awaited<ReturnType<typeof render>>,
  recover: () => void,
  text: RegExp | string,
) => {
  await expect.element(screen.getByText("Cannot load the data")).toBeVisible();
  recover();
  await screen.getByRole("button", { name: "Try again" }).click();
  await expect.element(screen.getByText(text).first()).toBeVisible();
  await expect
    .element(screen.getByText("Cannot load the data"))
    .not.toBeInTheDocument();
};

describe("Company error states", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  it("shows the error in the companies table and lists them after Try again", async () => {
    const { dataProvider, recover } = flakyProvider("companies", [
      buildCompany({ id: 1, name: "Acme" }),
    ]);
    const screen = await render(
      <StoryWrapper noRetry dataProvider={dataProvider}>
        <ResourceContextProvider value="companies">
          <ListBase>
            <CompanyTable isHidden={() => false} onDelete={() => {}} />
          </ListBase>
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await retryAndExpect(screen, recover, "Acme");
  });

  it("shows the error in the company contacts and lists them after Try again", async () => {
    const { dataProvider, recover } = flakyProvider("contacts_summary", [
      buildContact({
        id: 1,
        company_id: 1,
        first_name: "Ada",
        last_name: "Lovelace",
      }),
    ]);
    const screen = await render(
      <StoryWrapper
        noRetry
        initialEntries={["/companies/1/show/contacts"]}
        data={{ companies: [buildCompany({ id: 1, nb_contacts: 1 })] }}
        dataProvider={dataProvider}
      >
        <ResourceContextProvider value="companies">
          <CompanyShow id={1} />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await retryAndExpect(screen, recover, /Ada/);
  });

  it("shows the error in the company deals and lists them after Try again", async () => {
    const { dataProvider, recover } = flakyProvider("deals", [
      {
        ...buildDeal({ id: 1, name: "Big contract", company_id: 1 }),
        owner_id: 1,
      },
    ]);
    const screen = await render(
      <StoryWrapper
        noRetry
        initialEntries={["/companies/1/show/deals"]}
        data={{ companies: [buildCompany({ id: 1, nb_deals: 1 })] }}
        dataProvider={dataProvider}
      >
        <ResourceContextProvider value="companies">
          <CompanyShow id={1} />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await retryAndExpect(screen, recover, "Big contract");
  });

  it("shows the error in the mobile company contacts and lists them after Try again", async () => {
    const { dataProvider, recover } = flakyProvider("contacts_summary", [
      buildContact({
        id: 1,
        company_id: 1,
        first_name: "Ada",
        last_name: "Lovelace",
      }),
    ]);
    const company = buildCompany({ id: 1, nb_contacts: 1 });
    const screen = await render(
      <StoryWrapper noRetry dataProvider={dataProvider}>
        <ResourceContextProvider value="companies">
          <RecordContextProvider value={company}>
            <CompanyContactsMobile record={company} />
          </RecordContextProvider>
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await retryAndExpect(screen, recover, /Ada/);
  });
});
