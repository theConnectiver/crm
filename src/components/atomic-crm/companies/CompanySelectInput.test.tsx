import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";
import { vi } from "vitest";

import { StoryWrapper } from "@/test/StoryWrapper";
import { CompanyCreate } from "./CompanyCreate";

describe("Company Secteur and Taille fields", () => {
  afterEach(async () => {
    await page.viewport(1440, 900);
  });

  it("picks a sector and a size from listboxes, with no native select, and saves them", async () => {
    // Arrange
    const create = vi.fn().mockResolvedValue({ data: { id: 9, name: "Nova" } });
    const screen = await render(
      <StoryWrapper dataProvider={{ create }}>
        <ResourceContextProvider value="companies">
          <CompanyCreate />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    expect(document.querySelector("form select")).toBeNull();
    await screen.getByLabelText(/Company name/).fill("Nova");

    // Act
    await page.getByRole("combobox", { name: "Sector", exact: true }).click();
    await page.getByRole("option", { name: "Health Care" }).click();
    await page.getByRole("combobox", { name: "Size", exact: true }).click();
    await page.getByRole("option", { name: "10-49 employees" }).click();
    await page.getByRole("button", { name: "Create Company" }).click();

    // Assert
    await expect.poll(() => create.mock.calls.length).toBe(1);
    expect(create.mock.calls[0][1].data).toMatchObject({
      name: "Nova",
      sector: "health-care",
      size: 50,
    });
  });

  it.each([360, 390, 430])(
    "draws the Secteur and Taille triggers 44 px high at %i px",
    async (width) => {
      // Arrange
      await page.viewport(width, 844);
      await render(
        <StoryWrapper>
          <ResourceContextProvider value="companies">
            <CompanyCreate />
          </ResourceContextProvider>
        </StoryWrapper>,
      );

      // Act
      const sector = page
        .getByRole("combobox", { name: "Sector", exact: true })
        .element() as HTMLElement;
      const size = page
        .getByRole("combobox", { name: "Size", exact: true })
        .element() as HTMLElement;

      // Assert
      await expect.poll(() => sector.getBoundingClientRect().height).toBe(44);
      expect(size.getBoundingClientRect().height).toBe(44);
      const de = document.documentElement;
      expect(de.scrollWidth).toBeLessThanOrEqual(de.clientWidth);
    },
  );
});
