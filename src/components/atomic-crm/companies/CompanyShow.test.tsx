import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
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
    page.viewport(390, 844);
  });

  afterEach(() => {
    page.viewport(1440, 900);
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

  it("offers editing and deleting the company, with 44 px targets", async () => {
    const screen = await render(
      <StoryWrapper data={{ companies: [buildCompany({ id: 1 })] }}>
        <CompanyShow resource="companies" id={1} />
      </StoryWrapper>,
    );

    const edit = screen.getByRole("link", { name: "Edit company" });
    const remove = screen.getByRole("button", { name: "Delete" });
    await expect.element(edit).toHaveAttribute("href", "/companies/1");
    await expect.element(remove).toBeVisible();
    expect(
      (remove.element() as HTMLElement).getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44);
    expect(
      (edit.element() as HTMLElement).getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44);
  });

  it("shows no section title without content", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          companies: [
            buildCompany({
              id: 1,
              sector: "",
              size: undefined,
              created_at: undefined as unknown as string,
              sales_id: null as unknown as number,
              address: "",
              city: "",
              zipcode: "",
              state_abbr: "",
            }),
          ],
        }}
      >
        <CompanyShow resource="companies" id={1} />
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("heading", { name: "Acme" }))
      .toBeVisible();
    expect(document.body.textContent).not.toContain("Context");
    expect(document.body.textContent).not.toContain("Additional");
  });

  it("hides the contacts block when the company has no contact", async () => {
    const screen = await render(
      <StoryWrapper
        data={{ companies: [buildCompany({ id: 1, nb_contacts: 0 })] }}
      >
        <CompanyShow resource="companies" id={1} />
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("heading", { name: "Acme" }))
      .toBeVisible();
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

  it("shows the company initials next to its name in the header", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          companies: [
            buildCompany({ id: 1, name: "Acme Industries", sector: "Tech" }),
          ],
        }}
      >
        <CompanyShow resource="companies" id={1} />
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("heading", { name: "Acme Industries" }))
      .toBeVisible();
    await expect.element(screen.getByText("AI", { exact: true })).toBeVisible();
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

  it("offers editing and deleting the company in the header", async () => {
    const screen = await render(
      <StoryWrapper data={{ companies: [buildCompany({ id: 1 })] }}>
        <CompanyShow resource="companies" id={1} />
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("link", { name: "Edit company" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Delete" }))
      .toBeVisible();
  });
});
