import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { I18nContextProvider, ResourceContextProvider } from "ra-core";
import { i18nProvider } from "../providers/commons/i18nProvider";

import { buildCompany, StoryWrapper } from "@/test/StoryWrapper";
import type { Ownership } from "../types";
import { CompanyCreate } from "./CompanyCreate";
import { CompanyList } from "./CompanyList";

describe("Companies screens", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  it("lists every company as a table row with its sector and a link to its record", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          companies: [
            buildCompany({ id: 1, name: "Acme", sector: "retail" }),
            buildCompany({ id: 2, name: "Globex", sector: "technology" }),
            buildCompany({ id: 3, name: "Initech", sector: "other" }),
          ],
        }}
      >
        <ResourceContextProvider value="companies">
          <CompanyList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("heading", { name: /Companies/, level: 1 }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: /Acme/ }))
      .toHaveAttribute("href", "/companies/1/show");
    await expect
      .element(screen.getByRole("link", { name: /Globex/ }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: /Initech/ }))
      .toBeVisible();
    // 3 rows plus the header row.
    expect(document.querySelectorAll("table tr")).toHaveLength(4);
  });

  it("separates the title from the company count in its accessible name (A11)", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          companies: [
            buildCompany({ id: 1, name: "Acme" }),
            buildCompany({ id: 2, name: "Globex" }),
          ],
        }}
      >
        <ResourceContextProvider value="companies">
          <CompanyList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(
        screen.getByRole("heading", { level: 1, name: /^Companies ?, 2$/ }),
      )
      .toBeVisible();
  });

  it("sorts the table when a column header is clicked", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          companies: [
            buildCompany({ id: 1, name: "Acme" }),
            buildCompany({ id: 2, name: "Zeta" }),
          ],
        }}
      >
        <ResourceContextProvider value="companies">
          <CompanyList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByRole("link", { name: /Zeta/ }))
      .toBeVisible();

    await page.getByRole("button", { name: "Sort by Name" }).click();

    await expect
      .poll(() => document.querySelector("tbody tr")?.textContent)
      .toContain("Zeta");
  });

  it("creates a company from the form", async () => {
    const create = vi.fn().mockResolvedValue({ data: { id: 9, name: "Nova" } });
    const screen = await render(
      <StoryWrapper dataProvider={{ create }}>
        <ResourceContextProvider value="companies">
          <CompanyCreate />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await screen.getByLabelText(/Company name/).fill("Nova");
    await screen.getByLabelText(/Website/).fill("nova.example.com");
    await page.getByRole("button", { name: "Create Company" }).click();

    await expect.poll(() => create.mock.calls.length).toBe(1);
    expect(create.mock.calls[0][0]).toBe("companies");
    expect(create.mock.calls[0][1].data).toMatchObject({
      name: "Nova",
      website: "https://nova.example.com",
    });
  });

  it("carries the focus outline on the field container, not on the input", async () => {
    const screen = await render(
      <StoryWrapper>
        <ResourceContextProvider value="companies">
          <CompanyCreate />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await screen.getByLabelText(/Company name/).click();

    const field = document.querySelector<HTMLElement>('[data-field="name"]')!;
    const input = field.querySelector("input")!;
    expect(getComputedStyle(field).outlineWidth).toBe("2px");
    expect(getComputedStyle(field).outlineStyle).not.toBe("none");
    expect(getComputedStyle(input).outlineWidth).toBe("0px");
  });

  it("carries the focus outline of the search field on its container", async () => {
    const screen = await render(
      <StoryWrapper data={{ companies: [buildCompany({ id: 1 })] }}>
        <ResourceContextProvider value="companies">
          <CompanyList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await screen.getByLabelText("Search a company").click();

    const input = document.activeElement as HTMLInputElement;
    const container = input.closest<HTMLElement>(".focus-within\\:outline-2")!;
    expect(getComputedStyle(container).outlineWidth).toBe("2px");
    expect(getComputedStyle(input).outlineWidth).toBe("0px");
  });

  it("shows sectors in French in the list and in the filter", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          companies: [
            buildCompany({ id: 1, name: "Acme", sector: "health-care" }),
          ],
        }}
      >
        <I18nContextProvider value={i18nProvider}>
          <ResourceContextProvider value="companies">
            <CompanyList />
          </ResourceContextProvider>
        </I18nContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("button", { name: "Santé" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("cell", { name: "Santé" }))
      .toBeVisible();
    expect(document.body.textContent).not.toContain("Health Care");
  });

  it("keeps the table inside the page at a phone width, whatever the name length", async () => {
    await page.viewport(360, 780);
    try {
      await render(
        <StoryWrapper
          data={{
            companies: [
              buildCompany({
                id: 1,
                name: "Boulangerie Dupont et Fils avec un nom d'entreprise particulièrement long pour tester la troncature",
              }),
            ],
          }}
        >
          <ResourceContextProvider value="companies">
            <CompanyList />
          </ResourceContextProvider>
        </StoryWrapper>,
      );
      await expect
        .poll(() => document.querySelector("tbody tr")?.textContent)
        .toContain("Boulangerie");
      const de = document.documentElement;
      expect(de.scrollWidth).toBeLessThanOrEqual(de.clientWidth);
      expect(
        document.querySelector("table")!.getBoundingClientRect().right,
      ).toBeLessThanOrEqual(de.clientWidth);
    } finally {
      await page.viewport(1440, 900);
    }
  });

  it("shows the contact and deal counts under the name at a phone width", async () => {
    await page.viewport(360, 780);
    try {
      await render(
        <StoryWrapper
          data={{
            companies: [
              buildCompany({
                id: 1,
                name: "Acme",
                nb_contacts: 4,
                nb_deals: 2,
              }),
            ],
          }}
        >
          <ResourceContextProvider value="companies">
            <CompanyList />
          </ResourceContextProvider>
        </StoryWrapper>,
      );
      await expect
        .poll(() => document.querySelector("tbody tr")?.textContent)
        .toMatch(/4 contacts/);
      expect(document.querySelector("tbody tr")?.textContent).toMatch(
        /2 deals/,
      );
    } finally {
      await page.viewport(1440, 900);
    }
  });

  it("makes the phone filters title a visible control that opens the planned filters", async () => {
    await page.viewport(360, 780);
    try {
      const screen = await render(
        <StoryWrapper data={{ companies: [buildCompany({ id: 1 })] }}>
          <ResourceContextProvider value="companies">
            <CompanyList />
          </ResourceContextProvider>
        </StoryWrapper>,
      );
      const summary = screen.getByText("Filters", { exact: true });
      await expect.element(summary).toBeVisible();
      // The title carries an indicator: it is not a bare word above nothing.
      expect(
        document.querySelector("summary svg"),
        "disclosure indicator",
      ).not.toBeNull();
      expect(document.querySelector("details")!.open).toBe(false);
      await summary.click();
      expect(document.querySelector("details")!.open).toBe(true);
      await expect
        .element(screen.getByRole("heading", { name: "Size" }))
        .toBeVisible();
    } finally {
      await page.viewport(1440, 900);
    }
  });

  it("shows no rows-per-page choice for a short list", async () => {
    const screen = await render(
      <StoryWrapper data={{ companies: [buildCompany({ id: 1 })] }}>
        <ResourceContextProvider value="companies">
          <CompanyList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByRole("link", { name: /Acme/ }))
      .toBeVisible();
    expect(document.body.textContent).not.toContain("Rows per page");
  });

  it("tells a hidden owner from an unassigned company in the owner column", async () => {
    const screen = await render(
      <StoryWrapper
        data={{
          companies: [
            {
              ...buildCompany({ id: 1, name: "Acme" }),
              ...({ owner_id: 7, owner_email: null } as Ownership),
            },
            {
              ...buildCompany({ id: 2, name: "Globex" }),
              ...({ owner_id: null, owner_email: null } as Ownership),
            },
          ],
        }}
      >
        <ResourceContextProvider value="companies">
          <CompanyList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByRole("link", { name: /Acme/ }))
      .toBeVisible();
    const ownerCell = (name: string) =>
      Array.from(screen.container.querySelectorAll("tbody tr"))
        .find((row) => row.textContent?.includes(name))
        ?.querySelectorAll("td")[3]?.textContent;
    expect(ownerCell("Acme")).toBe("Another user");
    expect(ownerCell("Globex")).toBe("");
  });
});
