import { mkdirSync, writeFileSync } from "node:fs";
import { test, type Page } from "@playwright/test";
import { actors, baseUrl, freshAddress, sessionCookies } from "./support.ts";

// Design gate (L62): every screen at 390 and 1440 px, light and dark, with
// fictional data. Skipped unless E2E_SHOTS_DIR names the output folder. Besides
// the screenshots, each shot is measured: sideways scroll, interactive targets
// under 44 px (phone only) and a few common English words in the visible text.
// The result goes to <dir>/measures.json for docs/design/gate-l62.md.

const dir = process.env.E2E_SHOTS_DIR;
test.skip(!dir, "set E2E_SHOTS_DIR to take the screenshots");
test.setTimeout(600_000);

const root = actors().root;

type Seeded = { contactId: number; dealId: number };
async function seed(): Promise<Seeded> {
  const company = (
    await root.post("/api/companies", { name: "Martin et Fils" })
  ).json<{ id: number }>();
  const contact = (
    await root.post("/api/contacts", {
      first_name: "Camille",
      last_name: "Martin",
      email_jsonb: [{ email: "camille.martin@exemple.fr", type: "Work" }],
      company_id: company.id,
    })
  ).json<{ id: number }>();
  const deal = (
    await root.post("/api/deals", {
      name: "Contrat de maintenance",
      stage: "opportunity",
      amount: 12000,
      index: 0,
      company_id: company.id,
      contact_ids: [contact.id],
    })
  ).json<{ id: number }>();
  await root.post("/api/tasks", {
    contact_id: contact.id,
    type: "none",
    text: "Rappeler Camille",
    due_date: new Date(Date.now() + 86_400_000).toISOString(),
  });
  return { contactId: contact.id, dealId: deal.id };
}

const ENGLISH =
  /\b(the|and|with|your|save|cancel|delete|loading|search|settings|create|edit|add|no results|error|failed|please|sign in|log in|name|email|submit)\b/i;

async function measure(page: Page, width: number) {
  return page.evaluate(
    ({ width, englishSource }) => {
      const english = new RegExp(englishSource, "i");
      const sideways = document.documentElement.scrollWidth - window.innerWidth;
      const small: string[] = [];
      if (width < 768) {
        const sel =
          "a[href],button,[role=button],[role=tab],[role=menuitem],input:not([type=hidden]),select,textarea,[role=checkbox],[role=switch]";
        for (const el of document.querySelectorAll<HTMLElement>(sel)) {
          // A control inside a label is pressed through the label: measure that.
          const r = (el.closest("label") ?? el).getBoundingClientRect();
          const cs = getComputedStyle(el);
          if (r.width <= 1 || r.height <= 1 || cs.visibility === "hidden")
            continue;
          if (r.bottom < 0 || r.top > window.innerHeight * 3) continue;
          if (r.height < 43.5 || r.width < 43.5) {
            const label =
              el.getAttribute("aria-label") ||
              el.textContent?.trim().slice(0, 30) ||
              el.tagName;
            small.push(
              `${el.tagName.toLowerCase()} "${label}" ${Math.round(r.width)}x${Math.round(r.height)}`,
            );
          }
        }
      }
      const words = new Set<string>();
      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT,
      );
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || ["SCRIPT", "STYLE"].includes(el.tagName)) continue;
        const t = n.textContent?.trim() ?? "";
        if (t.length > 2 && el.getClientRects().length && english.test(t))
          words.add(t.slice(0, 60));
      }
      return { sideways, small, english: [...words] };
    },
    { width, englishSource: ENGLISH.source },
  );
}

test("design gate shots", async ({ browser }) => {
  mkdirSync(dir!, { recursive: true });
  const { contactId, dealId } = await seed();
  const screens: [string, string, boolean][] = [
    ["contacts", "/#/contacts", true],
    ["contact-hub", `/#/contacts/${contactId}/show`, true],
    ["companies", "/#/companies", true],
    ["deals", "/#/deals", true],
    ["deal-sheet", `/#/deals/${dealId}/show`, true],
    ["tasks", "/#/tasks", true],
    ["mail", "/#/mail", true],
    ["agenda", "/#/calendar", true],
    ["home", "/#/", true],
    ["address-book", "/#/address-book", true],
    ["tags", "/#/tags", true],
    ["settings", "/#/settings", true],
    ["settings-connected-apps", "/#/settings?tab=connected_apps", true],
    ["settings-rules", "/#/settings?tab=rules", true],
    ["approvals", "/#/approvals", true],
    ["ai-access", "/#/ai-access", true],
    ["profile", "/#/profile", true],
    ["devices", "/#/devices", true],
    ["administration", "/#/administration", true],
    ["system", "/#/system", true],
    ["not-found", "/#/no-such-page", true],
    ["login", "/#/login", false],
  ];
  const [cookieName, ...cookieValue] = sessionCookies().root.split("=");
  const measures: Record<string, unknown> = {};
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    for (const scheme of ["light", "dark"] as const) {
      const context = await browser.newContext({
        viewport: { width, height },
        colorScheme: scheme,
        locale: "fr-FR",
        hasTouch: width < 768,
        extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
      });
      const anon = await browser.newContext({
        viewport: { width, height },
        colorScheme: scheme,
        locale: "fr-FR",
        hasTouch: width < 768,
        extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
      });
      await context.addCookies([
        {
          name: cookieName,
          value: cookieValue.join("="),
          domain: new URL(baseUrl).hostname,
          path: "/",
          secure: true,
          httpOnly: true,
          sameSite: "Strict",
        },
      ]);
      for (const [name, path, authed] of screens) {
        const page = await (authed ? context : anon).newPage();
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        const tag = `${name}-${width}-${scheme}`;
        await page.screenshot({ path: `${dir}/${tag}.png` });
        measures[tag] = await measure(page, width);
        await page.close();
      }
      // Global search overlay and the connected-apps tab of Accès IA.
      const page = await context.newPage();
      await page.goto("/#/");
      await page.waitForLoadState("networkidle");
      await page
        .getByRole("button", { name: "Rechercher", exact: true })
        .first()
        .click();
      await page.keyboard.type("Martin");
      await page.getByText("Saisissez au moins 2").waitFor({ state: "hidden" });
      await page.waitForLoadState("networkidle");
      const tag = `search-${width}-${scheme}`;
      await page.screenshot({ path: `${dir}/${tag}.png` });
      measures[tag] = await measure(page, width);
      await page.close();
      await context.close();
      await anon.close();
    }
  }
  writeFileSync(`${dir}/measures.json`, JSON.stringify(measures, null, 1));
});
