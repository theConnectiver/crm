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
    await expect.poll(() => imported).not.toBeNull();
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

describe("ContactImportReview existing contacts limit", () => {
  it("warns that duplicates cannot be detected when saved contacts exceed the loaded page", async () => {
    // Arrange
    const getList = async () => ({
      data: [{ id: 1, first_name: "Zoé", last_name: "Roux", email_jsonb: [] }],
      total: 25000,
    });

    // Act
    const screen = await render(
      <StoryWrapper dataProvider={{ getList } as unknown as DataProvider}>
        <ContactImportReview
          file={new File([csv], "contacts.csv", { type: "text/csv" })}
          onChange={() => {}}
        />
      </StoryWrapper>,
    );

    // Assert
    await expect
      .element(screen.getByRole("alert").getByText(/cannot be detected/))
      .toBeVisible();
  });
});

describe("ContactImportReview renamed columns", () => {
  it("maps renamed columns by hand and flags the row matching a saved contact", async () => {
    // Arrange
    const getList = async () => ({
      data: [
        {
          id: 1,
          first_name: "Camille",
          last_name: "Martin",
          email_jsonb: [{ email: "camille@exemple.fr" }],
        },
      ],
      total: 1,
    });
    const screen = await render(
      <StoryWrapper dataProvider={{ getList } as unknown as DataProvider}>
        <ContactImportReview
          file={
            new File(
              ["Prénom,Nom,Courriel\nCamille,Martin,camille@exemple.fr\n"],
              "contacts.csv",
              { type: "text/csv" },
            )
          }
          onChange={() => {}}
        />
      </StoryWrapper>,
    );

    // Act
    await screen.getByLabelText("First name").click();
    await page
      .getByRole("listbox")
      .last()
      .getByRole("option", { name: "Prénom" })
      .click();
    await screen.getByLabelText("Last name").click();
    await page
      .getByRole("listbox")
      .last()
      .getByRole("option", { name: "Nom", exact: true })
      .click();
    await screen.getByLabelText("Work email").click();
    await page
      .getByRole("listbox")
      .last()
      .getByRole("option", { name: "Courriel" })
      .click();

    // Assert
    await expect.element(screen.getByText("Possible duplicates")).toBeVisible();
    await expect
      .element(screen.getByText("Same email address as an existing contact."))
      .toBeVisible();
  });
});

describe("ContactImportReview existing contacts request", () => {
  it("asks for no more rows than the server accepts per page", async () => {
    // Arrange
    const perPages: number[] = [];
    const getList = async (
      _: string,
      params: { pagination: { perPage: number } },
    ) => {
      perPages.push(params.pagination.perPage);
      return { data: [], total: 0 };
    };

    // Act
    await render(
      <StoryWrapper dataProvider={{ getList } as unknown as DataProvider}>
        <ContactImportReview
          file={new File([csv], "contacts.csv", { type: "text/csv" })}
          onChange={() => {}}
        />
      </StoryWrapper>,
    );

    // Assert
    await expect.poll(() => perPages.length).toBeGreaterThan(0);
    expect(Math.max(...perPages)).toBeLessThanOrEqual(1000);
  });
});

describe("ContactImportReview renamed columns", () => {
  it("flags only the row whose address a saved contact holds, even when the list returns that contact for every lookup", async () => {
    // Arrange: FR headers, two rows sharing a last name, only Camille's address is saved
    const tag = "imp123";
    const fr = [
      "Prénom,Nom,Courriel",
      `Camille,${tag},${tag}@exemple.fr`,
      `Louis,${tag},autre-${tag}@exemple.fr`,
    ].join("\n");
    let imported: File | null = null;
    const getList = async () => ({
      data: [
        {
          id: 1,
          first_name: "Camille",
          last_name: tag,
          email_jsonb: [{ email: `${tag}@exemple.fr`, type: "Work" }],
        },
      ],
      total: 1,
    });

    // Act
    const screen = await render(
      <StoryWrapper dataProvider={{ getList } as unknown as DataProvider}>
        <ContactImportReview
          file={new File([fr], "contacts.csv", { type: "text/csv" })}
          onChange={(file) => {
            imported = file;
          }}
        />
      </StoryWrapper>,
    );

    // Assert
    await expect.element(screen.getByText("Possible duplicates")).toBeVisible();
    await expect.element(screen.getByText(/1 row/)).toBeVisible();
    await expect
      .poll(async () => (await imported?.text()) ?? "")
      .toContain("Louis");
    expect(await imported!.text()).not.toContain("Camille");
  });
});
