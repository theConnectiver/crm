import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import type { DataProvider } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import { ContactImportReview } from "./ContactImportReview";

const csv = [
  "first_name,last_name,company,email_work",
  "Camille,Martin,Exemple,camille.martin@exemple.fr",
  "Louis,Durand,Autre,louis.durand@exemple.fr",
].join("\n");

describe("ContactImportReview", () => {
  it("flags a row sharing an email with a saved contact and imports it only when the owner chooses to create it", async () => {
    // Arrange
    let imported: File | null = null;
    const getList = async () => ({
      data: [
        {
          id: 1,
          first_name: "Camille",
          last_name: "Martin",
          email_jsonb: [{ email: "camille.martin@exemple.fr" }],
        },
      ],
      total: 1,
    });
    const screen = await render(
      <StoryWrapper dataProvider={{ getList } as unknown as DataProvider}>
        <ContactImportReview
          file={new File([csv], "contacts.csv", { type: "text/csv" })}
          onChange={(file) => {
            imported = file;
          }}
        />
      </StoryWrapper>,
    );

    // Assert: the row is flagged, skipped by default, never merged silently
    await expect.element(screen.getByText("Possible duplicates")).toBeVisible();
    await expect
      .poll(async () => (await imported?.text()) ?? "")
      .not.toContain("Camille");
    expect(await imported!.text()).toContain("Louis");

    // Act: the owner chooses to create it anyway
    await screen.getByLabelText("Choice for Camille Martin").click();
    await page.getByRole("option", { name: "Create anyway" }).click();

    // Assert
    await expect
      .poll(async () => (await imported?.text()) ?? "")
      .toContain("Camille");
  });
});
