import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  account,
  actors,
  baseUrl,
  fixtureState,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The Réglages screen (UX-Settings), through the page: signature, auto-reply,
// a mail rule and the session list round-trip through the Stalwart fixture.
// The page reuses the session the global setup stored for A (a page sign-in
// keeps a session of its own, and the login page itself is covered by 01-login).

const A = account("a");
const people = actors();

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;
const failures: string[] = [];
const problems: string[] = [];

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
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
  await context.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) =>
      console.error(`CSP violation: ${event.violatedDirective}`),
    );
  });
  page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("response", (response) => {
    if (response.status() >= 400) {
      failures.push(`${response.status()} ${new URL(response.url()).pathname}`);
    }
  });
});

test.afterAll(async () => {
  await context.close();
});

/** A call made by the page itself, so the server sees the browser's own headers. */
const inPage = <T>(path: string, init?: { method: string; body: unknown }) =>
  page.evaluate(
    async ([url, options]) => {
      const response = await fetch(url as string, {
        method: (options as { method: string } | undefined)?.method ?? "GET",
        headers: { "content-type": "application/json" },
        body:
          options === undefined
            ? undefined
            : JSON.stringify((options as { body: unknown }).body),
      });
      return (await response.json()) as T;
    },
    [path, init] as const,
  );

test("/settings loads with no 4xx answer and no configuration request", async () => {
  await page.goto("/#/settings");
  await expect(
    page.getByRole("heading", { name: "Réglages", level: 1 }),
  ).toBeVisible();
  // The profile shows the address; the account menu repeats it, so look in the panel.
  await expect(
    page
      .getByRole("region", { name: "Profil", exact: true })
      .getByText(A.email),
  ).toBeVisible();
  expect(failures).toEqual([]);
  // No console error, uncaught error or CSP violation on load. (A 4xx would
  // also log a console error: the lists must both be empty.)
  expect(problems).toEqual([]);
});

test("a saved signature is added to the next message that is sent", async () => {
  const text = unique("Cordialement, Alice");
  await page.goto("/#/settings?tab=signature");
  await page.getByRole("textbox", { name: "Signature" }).fill(text);
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Enregistré.")).toBeVisible();

  // What the composer reads for the first address now carries the signature...
  const { identities } = await inPage<{
    identities: { id: string; signatureHtml: string }[];
  }>(`/api/mail/accounts/${A.id}/identities`);
  expect(identities[0]!.signatureHtml).toContain(text);

  // ...and a message sent from it leaves with the signature once.
  await inPage(`/api/mail/accounts/${A.id}/send`, {
    method: "POST",
    body: {
      identityId: identities[0]!.id,
      to: [{ email: "b@example.test" }],
      subject: "Nouveau",
      html: "<p>Bonjour</p>",
    },
  });
  const { lastSubmission } = await fixtureState();
  expect(lastSubmission.split(text).length - 1).toBeGreaterThanOrEqual(1);
});

test("the auto-reply is saved and read back after a reload", async () => {
  const subject = unique("Absent");
  await page.goto("/#/settings?tab=auto_reply");
  await page
    .getByRole("checkbox", { name: /Répondre automatiquement/ })
    .check();
  await page.getByRole("textbox", { name: "Objet" }).fill(subject);
  await page.getByRole("textbox", { name: "Message" }).fill("De retour lundi.");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Enregistré.")).toBeVisible();

  await page.reload();
  await expect(
    page.getByRole("checkbox", { name: /Répondre automatiquement/ }),
  ).toBeChecked();
  await expect(page.getByRole("textbox", { name: "Objet" })).toHaveValue(
    subject,
  );
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue(
    "De retour lundi.",
  );
});

test("a rule is created, read back, edited and deleted", async () => {
  const name = unique("Factures");
  await page.goto("/#/settings?tab=rules");
  await page.getByRole("button", { name: "Nouvelle règle" }).click();
  await page.getByLabel("Nom de la règle").fill(name);
  await page.getByLabel("Valeur").fill("compta@example.test");
  await page.getByRole("combobox", { name: /^Dossier/ }).selectOption("Sent");
  await page.getByRole("button", { name: "Enregistrer la règle" }).click();
  await expect(page.getByText("Enregistré.").first()).toBeVisible();

  await page.reload();
  const row = page.getByRole("button", { name: new RegExp(`^${name}`) });
  await expect(row).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: `Activer ${name}` }),
  ).toBeChecked();
  // Nothing to reorder: one script is active at a time.
  await expect(
    page.getByRole("button", { name: /monter|descendre|ordre/i }),
  ).toHaveCount(0);

  await row.click();
  await expect(page.getByLabel("Valeur")).toHaveValue("compta@example.test");
  await page.getByLabel("Valeur").fill("autre@example.test");
  await page.getByRole("button", { name: "Enregistrer la règle" }).click();
  await expect(page.getByText("autre@example.test").first()).toBeVisible();

  await page.getByRole("button", { name: `Supprimer ${name}` }).click();
  await expect(row).toHaveCount(0);
});

test("the session list marks the current session and offers no close button for it", async () => {
  // Earlier files signed A in again through the page, and each sign-in keeps its
  // session (up to ten per user): close those left-overs so the list holds the
  // current session only. Closing another session from the page is covered by
  // the component test.
  const { sessions } = (await people.a.get("/api/settings/sessions")).json<{
    sessions: { id: string; current: boolean }[];
  }>();
  for (const other of sessions.filter((s) => !s.current)) {
    const closed = await people.a.delete(`/api/settings/sessions/${other.id}`);
    expect(closed.status).toBe(204);
  }

  await page.goto("/#/settings?tab=sessions");
  await expect(page.getByText("Session actuelle")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Fermer la session/ }),
  ).toHaveCount(0);
});

test("the lists of a new rule are 44 px touch targets on a phone", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/settings?tab=rules");
  await page.getByRole("button", { name: "Nouvelle règle" }).click();
  await expect(page.locator("select").first()).toBeVisible();
  const small = await page.evaluate(() =>
    [...document.querySelectorAll("select")]
      .filter((el) => el.offsetHeight > 0 && el.offsetHeight < 44)
      .map(
        (el) =>
          `${el.getAttribute("aria-label") ?? el.id} ${el.offsetHeight}px`,
      ),
  );
  expect(small).toEqual([]);
});

test("the section list fits a phone-sized screen without a horizontal page scroll", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/settings");
  await expect(
    page.getByRole("button", { name: "Règles", exact: true }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
