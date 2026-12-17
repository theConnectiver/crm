import { expect, test } from "@playwright/test";
import { actors, unique } from "./support.ts";
import { signedInContext } from "./ui.ts";

// Ported from e2e/globalSearch.spec.ts: an old contact is found despite many
// newer notes mentioning them.

const people = actors();

test("finds an old contact despite many newer notes mentioning them", async ({
  browser,
}) => {
  const word = unique("Zebulon").replace(/\s+/g, "").toLowerCase();
  const contact = await people.a.post("/api/contacts", {
    first_name: word,
    last_name: "Durand",
    email_jsonb: [],
  });
  expect(contact.status).toBe(201);
  const contactId = contact.json<{ id: number }>().id;
  // The contact is created before its notes, so every note is newer
  for (let index = 1; index <= 12; index += 1) {
    const note = await people.a.post("/api/contact_notes", {
      contact_id: contactId,
      text: `Called ${word} about the renewal (${index})`,
    });
    expect(note.status).toBe(201);
  }

  const context = await signedInContext(browser, "a");
  const page = await context.newPage();
  await page.goto("/#/");
  await expect(page.getByText("Dernière activité")).toBeVisible();
  await page.getByRole("button", { name: "Rechercher", exact: true }).click();
  await page.getByPlaceholder("Rechercher dans Cosmo").fill(word);

  const contacts = page.getByRole("group", { name: "Contacts" });
  await expect(contacts.getByRole("option")).toHaveCount(1);
  await expect(contacts.getByRole("option")).toContainText(`${word} Durand`);

  // 3 notes, then the rest of the 10 fetched once expanded
  const notes = page.getByRole("group", { name: "Notes de contact" });
  await expect(notes.getByRole("option")).toHaveCount(4);
  await notes.getByRole("option", { name: "Afficher plus" }).click();
  await expect(notes.getByRole("option")).toHaveCount(10);
  await context.close();
});
