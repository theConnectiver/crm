import { render } from "vitest-browser-react";
import {
  buildCompany,
  buildContact,
  buildDeal,
  StoryWrapper,
} from "@/test/StoryWrapper";
import { CompanyShow } from "./CompanyShow";

const mockIsMobile = vi.hoisted(() => vi.fn(() => true));
vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: mockIsMobile,
}));

const mockRequest = vi.hoisted(() => vi.fn());
vi.mock("../providers/http/httpClient", () => ({
  createHttpClient: () => ({ request: mockRequest }),
}));

describe("CompanyShow on mobile", () => {
  beforeEach(() => {
    mockIsMobile.mockReturnValue(true);
  });

  it("lists the company contacts, each linking to its contact page", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          companies: [buildCompany({ id: 1, nb_contacts: 2 })],
          contacts: [
            buildContact({ id: 1, company_id: 1, title: "CTO" }),
            buildContact({
              id: 2,
              company_id: 1,
              first_name: "Grace",
              last_name: "Hopper",
              title: "Admiral",
            }),
            buildContact({
              id: 3,
              company_id: null,
              first_name: "Alan",
              last_name: "Turing",
            }),
          ],
        }}
      >
        <CompanyShow resource="companies" id={1} />
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("heading", { name: "Contacts" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: /Ada Lovelace/ }))
      .toHaveAttribute("href", "/contacts/1/show");
    await expect
      .element(screen.getByRole("link", { name: /Grace Hopper/ }))
      .toHaveAttribute("href", "/contacts/2/show");
    await expect
      .element(screen.getByRole("link", { name: /Alan Turing/ }))
      .not.toBeInTheDocument();
  });

  it("hides the contacts block when the company has no contact", async () => {
    const screen = await render(
      <StoryWrapper
        data={{ companies: [buildCompany({ id: 1, nb_contacts: 0 })] }}
      >
        <CompanyShow resource="companies" id={1} />
      </StoryWrapper>,
    );

    await expect.element(screen.getByText("Acme")).toBeVisible();
    await expect
      .element(screen.getByRole("heading", { name: "Contacts" }))
      .not.toBeInTheDocument();
  });
});

describe("CompanyShow on desktop", () => {
  beforeEach(() => {
    mockIsMobile.mockReturnValue(false);
    mockRequest.mockImplementation(async (path: string) => ({
      data:
        path === "/api/meta/pipelines"
          ? [{ id: 1 }]
          : [
              {
                pipeline_id: 1,
                key: "qualified",
                label: "Qualifié",
                position: 0,
              },
              { pipeline_id: 2, key: "other", label: "Autre", position: 0 },
            ],
    }));
  });

  it("labels the deals with the pipeline stages and shows amounts in euros", async () => {
    const screen = await render(
      <StoryWrapper
        initialEntries={["/companies/1/show/deals"]}
        data={{
          companies: [buildCompany({ id: 1, nb_deals: 1 })],
          deals: [
            buildDeal({
              id: 1,
              company_id: 1,
              stage: "qualified",
              amount: 5000,
            }),
          ],
        }}
      >
        <CompanyShow resource="companies" id={1} />
      </StoryWrapper>,
    );

    await expect.element(screen.getByText(/Qualifié, .*€/)).toBeVisible();
  });
});
