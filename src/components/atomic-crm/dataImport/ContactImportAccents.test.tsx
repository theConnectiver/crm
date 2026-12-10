import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import type { DataProvider } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import { ImportPage } from "../misc/ImportPage";

const csv = [
  "Prénom,Nom,Courriel",
  "Camille,Martin,camille.martin@exemple.fr",
  "Louis,Durand,louis.durand@exemple.fr",
].join("\n");

describe("Contact import with headers identical to the field labels", () => {
  it("shows the mapped columns and creates the contact when the owner clicks Importer", async () => {
    // Arrange
    const created: Record<string, unknown>[] = [];
    const dataProvider = {
      getList: async () => ({
        data: [
          {
            id: 99,
            first_name: "Camille",
            last_name: "Martin",
            email_jsonb: [{ email: "camille.martin@exemple.fr" }],
          },
        ],
        total: 1,
      }),
      getMany: async () => ({ data: [] }),
      create: async (_resource: string, params: { data: object }) => {
        created.push(params.data as Record<string, unknown>);
        return { data: { ...params.data, id: created.length } };
      },
    } as unknown as DataProvider;
    const screen = await render(
      <StoryWrapper dataProvider={dataProvider}>
        <ImportPage />
      </StoryWrapper>,
    );
    await expect
      .poll(() => document.querySelector('input[type="file"]'))
      .toBeTruthy();
    const input =
      document.querySelector<HTMLInputElement>('input[type="file"]')!;

    // Act
    await page
      .elementLocator(input)
      .upload(new File([csv], "contacts.csv", { type: "text/csv" }));

    // Assert: the auto-mapped columns are visibly selected
    await expect
      .poll(() => document.querySelector("#map-first_name")?.textContent)
      .toContain("Prénom");
    expect(document.querySelector("#map-last_name")?.textContent).toContain(
      "Nom",
    );

    await expect.element(page.getByText("Possible duplicates")).toBeVisible();

    // Act
    await screen.getByRole("button", { name: /^import$/i }).click();

    // Assert
    await expect.poll(() => created.length).toBe(1);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      first_name: "Louis",
      last_name: "Durand",
    });
  });
});
