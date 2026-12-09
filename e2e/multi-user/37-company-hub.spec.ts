import { expect, test } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The company hub (CRM-3): the company page shows the caller's mail count and
// the merged timeline of its people. The server answer is stubbed (no mail
// index can be seeded here). French only, phone width.

test("the company page shows the mail count and the merged timeline", async ({
  browser,
}) => {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "fr-FR",
    isMobile: true,
    hasTouch: true,
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  await ctx.addCookies([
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
  const page = await ctx.newPage();
  await page.route(/\/api\/companies\/\d+\/hub/, (route) =>
    route.fulfill({
      json: {
        contacts: [],
        deals: [],
        mailCount: 2,
        items: [
          {
            id: "m1",
            kind: "mail",
            ts: Date.now(),
            subject: "Devis hub",
            direction: "in",
            hasAttachment: false,
          },
        ],
      },
    }),
  );
  const created = await actors().root.post("/api/companies", {
    name: unique("Hub"),
  });
  expect(created.status).toBe(201);
  const { id } = created.json<{ id: number }>();
  await page.goto(`/#/companies/${id}/show`);
  await expect(page.getByTestId("hub-mail-count")).toContainText("2 courriers");
  await expect(page.getByText("Devis hub")).toBeVisible();
  await ctx.close();
});
