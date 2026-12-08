import { createHash, randomBytes } from "node:crypto";
import { test, type Page } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// Design review screenshots of the Accès IA and À valider screens, with
// fictional data. Skipped unless E2E_SHOTS_DIR names the output folder; set
// E2E_SHOTS_STAGE to "after" (default) or "before" (the screen without
// approvals and grants, from the previous build).

const dir = process.env.E2E_SHOTS_DIR;
const stage = process.env.E2E_SHOTS_STAGE ?? "after";
test.skip(!dir, "set E2E_SHOTS_DIR to take the screenshots");
test.setTimeout(180_000);

const root = actors().root;
const form = (data: Record<string, string | string[]>) =>
  new URLSearchParams(
    Object.entries(data).flatMap(([k, v]) =>
      ([] as string[]).concat(v).map((x): [string, string] => [k, x]),
    ),
  ).toString();

async function seed() {
  const key = (
    await root.post("/api/admin/ai-access/keys", {
      name: "Assistant de Camille",
      scope: "write",
    })
  ).json<{ id: number; token: string }>();
  const contact = (
    await root.post("/api/contacts", {
      first_name: "Camille",
      last_name: "Martin",
      email: "camille.martin@exemple.fr",
    })
  ).json<{ id: number }>();
  await root.delete(`/api/contacts/${contact.id}`, {
    headers: { authorization: `Bearer ${key.token}` },
    anonymous: true,
  });
  const company = (
    await root.post("/api/companies", { name: unique("Martin et Fils") })
  ).json<{ id: number }>();
  await root.delete(`/api/companies/${company.id}`, {
    headers: { authorization: `Bearer ${key.token}` },
    anonymous: true,
  });
  // A connected application: register a public client, then consent as root.
  const registered = await root.post(
    "/oauth/register",
    {
      client_name: "Assistant IA",
      redirect_uris: ["http://127.0.0.1:8765/callback"],
    },
    { anonymous: true },
  );
  const clientId = registered.json<{ client_id: string }>().client_id;
  const challenge = createHash("sha256")
    .update(randomBytes(32).toString("base64url"))
    .digest("base64url");
  const scopes = ["contacts:read", "contacts:write", "mail:read", "delete"];
  const res = await fetch(`${baseUrl}/oauth/consent`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie: root.cookie ?? "",
      origin: baseUrl,
      "sec-fetch-site": "same-origin",
      "x-forwarded-for": freshAddress(),
    },
    body:
      form({
        client_id: clientId,
        redirect_uri: "http://127.0.0.1:8765/callback",
        response_type: "code",
        code_challenge: challenge,
        code_challenge_method: "S256",
        state: "x",
        scope: scopes.join(" "),
      }) +
      "&" +
      form({ decision: "allow", grant: scopes }),
  });
  if (res.status !== 200) throw new Error(`consent failed: ${res.status}`);
}

async function shoot(page: Page, path: string, name: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: `${dir}/${stage}-${name}.png` });
}

test("screenshots", async ({ browser }) => {
  if (stage === "after") await seed();
  else {
    await root.post("/api/admin/ai-access/keys", {
      name: "Assistant de Camille",
      scope: "write",
    });
  }
  const [cookieName, ...cookieValue] = sessionCookies().root.split("=");
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    for (const scheme of ["light", "dark"] as const) {
      const context = await browser.newContext({
        viewport: { width, height },
        colorScheme: scheme,
        locale: "fr-FR",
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
      const page = await context.newPage();
      const tag = `${width}-${scheme}`;
      await shoot(page, "/#/ai-access", `ai-access-${tag}`);
      if (stage === "after") {
        await page.getByRole("tab", { name: "Clés API (ancien mode)" }).click();
        await page.screenshot({ path: `${dir}/after-keys-${tag}.png` });
        await shoot(page, "/#/approvals", `approvals-${tag}`);
      }
      await context.close();
    }
  }
});
