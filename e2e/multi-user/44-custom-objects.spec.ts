import { expect, test } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// CRM-8: the super-admin defines an object, a user fills a record linked to a
// company, the record shows in the generic screens and in global search, and
// a user cannot define objects.

const people = actors();

test("a custom object is defined, filled, linked, listed and found in search", async ({
  browser,
}) => {
  const suffix = Date.now()
    .toString(36)
    .replace(/[^a-z0-9]/g, "");
  const key = `contrat_${suffix}`;
  const company = await people.root.post("/api/companies", {
    name: unique("Société Martin"),
  });
  expect(company.status).toBe(201);
  const companyId = company.json<{ id: number }>().id;

  const denied = await people.a.post("/api/objects", {
    key,
    label: "Contrat",
    label_plural: "Contrats",
  });
  expect(denied.status).toBe(403);

  const defined = await people.root.post("/api/objects", {
    key,
    label: "Contrat",
    label_plural: "Contrats",
    fields: [
      { key: "nom", label: "Nom", type: "text", required: true },
      { key: "societe", label: "Société", type: "link", target: "company" },
    ],
  });
  expect(defined.status).toBe(201);

  const title = unique("Contrat Camille Martin");
  const record = await people.a.post(`/api/objects/${key}/records`, {
    data: { nom: title, societe: companyId },
  });
  expect(record.status).toBe(201);
  const id = record.json<{ id: number }>().id;

  const search = await people.b.get(
    `/api/search?q=${encodeURIComponent(title)}&resources=custom_records`,
  );
  expect(search.json<{ object_key: string; record_id: number }[]>()).toEqual([
    expect.objectContaining({ object_key: key, record_id: id }),
  ]);

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  try {
    const [name, ...value] = sessionCookies().a.split("=");
    await context.addCookies([
      {
        name,
        value: value.join("="),
        domain: new URL(baseUrl).hostname,
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "Strict",
      },
    ]);
    const page = await context.newPage();
    await page.goto(`/#/objects/${key}`);
    await expect(page.getByText(title)).toBeVisible();
    await page.getByRole("link", { name: title }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(
      page.getByRole("link", { name: new RegExp(`Entreprise #${companyId}`) }),
    ).toBeVisible();
  } finally {
    await context.close();
  }

  const refused = await people.root.delete(`/api/objects/${key}`);
  expect(refused.status).toBe(409);
  const removed = await people.root.delete(`/api/objects/${key}?confirm=true`);
  expect(removed.status).toBe(200);
});
