import { expect, test, type Page } from "@playwright/test";
import { actors, baseUrl, freshAddress, sessionCookies } from "./support.ts";

// AI-5: the assistant panel. Disabled: it says so and offers no ask. Enabled:
// a question is queued and its failure (the model address is a closed local
// port) is shown in French. No horizontal scroll from 360 to 1440 px.

test.describe.configure({ mode: "serial" });

const root = actors().root;
const WIDTHS = [360, 390, 430, 1440];
let page: Page;

// A closed local port: enabling needs an endpoint and a key, and no request
// can leave the machine.
const setEnabled = (enabled: boolean) =>
  root.call("PUT", "/api/admin/assistant-config", {
    json: enabled
      ? {
          endpointUrl: "http://127.0.0.1:9/v1",
          apiKey: "dummy-key",
          allowedScopes: ["contacts:read"],
          enabled: true,
        }
      : {
          endpointUrl: null,
          clearKey: true,
          allowedScopes: ["contacts:read"],
          enabled: false,
        },
  });

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "fr-FR",
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  const [name, ...value] = sessionCookies().root.split("=");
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
  page = await context.newPage();
});

test.afterAll(async () => {
  await setEnabled(false);
});

test("a disabled assistant says so in French and offers no ask", async () => {
  expect((await setEnabled(false)).status).toBe(200);
  await page.goto("/#/assistant");
  await expect(page.getByText("L'assistant est désactivé")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Envoyer la demande" }),
  ).toHaveCount(0);
});

test("an enabled assistant queues a question and shows the unreachable model in French", async () => {
  expect((await setEnabled(true)).status).toBe(200);
  // Same hash as the previous test: goto alone does not reload the page, so
  // the panel would keep the "disabled" state it fetched earlier.
  await page.goto("/#/assistant");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Assistant" })).toBeVisible();
  await page.getByLabel("Votre demande").fill("Qui dois-je relancer ?");
  await page.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(
    page
      .getByText(
        "Le modèle est injoignable. Vérifiez sa connexion, puis réessayez.",
      )
      .first(),
  ).toBeVisible();
});

for (const width of WIDTHS) {
  test(`the panel fits ${width} px with targets of 44 px on a phone`, async () => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/#/assistant");
    const send = page.getByRole("button", { name: "Envoyer la demande" });
    await expect(send).toBeVisible();
    if (width < 768) {
      const box = await send.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}
