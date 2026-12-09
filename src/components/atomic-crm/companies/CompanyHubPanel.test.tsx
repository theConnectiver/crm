import { render } from "vitest-browser-react";
import { buildCompany, StoryWrapper } from "@/test/StoryWrapper";
import { CompanyHubPanel } from "./CompanyHubPanel";

const mockRequest = vi.hoisted(() => vi.fn());
vi.mock("../providers/http/httpClient", () => ({
  createHttpClient: () => ({ request: mockRequest }),
}));

const hub = {
  contacts: [],
  deals: [],
  mailCount: 3,
  items: [
    {
      id: "m1",
      kind: "mail",
      ts: 2000,
      subject: "Devis",
      direction: "in",
      hasAttachment: false,
    },
    { id: "c1", kind: "deal", ts: 1000, dealId: 7, name: "Gros contrat" },
  ],
};

describe("CompanyHubPanel", () => {
  beforeEach(() => mockRequest.mockReset());

  it("shows the mail count and the merged timeline rows", async () => {
    mockRequest.mockResolvedValue({ data: hub });
    const screen = await render(
      <StoryWrapper data={{ companies: [buildCompany({ id: 1 })] }}>
        <CompanyHubPanel companyId={1} />
      </StoryWrapper>,
    );
    await expect.element(screen.getByText("Devis")).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Gros contrat" }))
      .toHaveAttribute("href", "/deals/7/show");
    await expect.element(screen.getByTestId("hub-mail-count")).toBeVisible();
    expect(mockRequest.mock.calls[0]?.[0]).toBe("/api/companies/1/hub");
  });

  it("says nothing is exchanged when the hub is empty", async () => {
    mockRequest.mockResolvedValue({
      data: { ...hub, mailCount: 0, items: [] },
    });
    const screen = await render(
      <StoryWrapper data={{ companies: [buildCompany({ id: 1 })] }}>
        <CompanyHubPanel companyId={1} />
      </StoryWrapper>,
    );
    await expect.element(screen.getByText("No mail exchanged")).toBeVisible();
  });
});
