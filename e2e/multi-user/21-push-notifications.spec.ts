import { randomBytes } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { actors, baseUrl, freshAddress, sessionCookies } from "./support.ts";

// Web Push from Settings > Notifications (PUSH-E2E), on a phone-sized screen.
// The browser side is mocked (PushManager, Notification, the service worker
// registration): headless Chromium has no push service. The server side is real:
// VAPID keys (throwaway, made by local-stack.ts), the subscription routes, the
// endpoint guard and the sender. Only the final HTTPS hop to the vendor push
// service is replaced by a stub in the server (fixture/push-transport-stub.cjs),
// so "test push sent" proves the sender ran, not that a vendor delivered it.
// The suite fails unless push is enabled on the stack (VAPID set by local-stack.ts).
// The only opt-out is E2E_PUSH=off, which skips the whole suite explicitly.

const people = actors();

test.describe.configure({ mode: "serial" });

const b64url = (bytes: Buffer) => bytes.toString("base64url");
const subscriptionFor = (tag: string) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${tag}-${randomBytes(6).toString("hex")}`,
  keys: {
    p256dh: b64url(Buffer.concat([Buffer.from([4]), randomBytes(64)])),
    auth: b64url(randomBytes(16)),
  },
});
const A_SUB = subscriptionFor("a");

let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  if (process.env.E2E_PUSH === "off") {
    test.skip(true, "push disabled on this stack (E2E_PUSH=off)");
  }
  const key = await people.a.get("/api/push/public-key");
  expect(
    key.status,
    "push must be enabled on the e2e stack (VAPID set by local-stack.ts)",
  ).toBe(200);

  context = await browser.newContext({
    viewport: { width: 390, height: 844 },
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
  // The mocked browser. The permission calls are logged on window so the spec
  // can prove the prompt only comes after the click; the subscription lives in
  // localStorage so it survives a reload like the real one does.
  await context.addInitScript((sub) => {
    const w = window as unknown as Record<string, unknown>;
    w.__permissionCalls = 0;
    let permission = "default";
    w.Notification = {
      get permission() {
        return permission;
      },
      requestPermission: async () => {
        (w.__permissionCalls as number) += 1;
        permission = "granted";
        return permission;
      },
    };
    w.PushManager = function PushManager() {};
    const stored = () => localStorage.getItem("e2e-push-sub");
    const handle = () => ({
      endpoint: sub.endpoint,
      toJSON: () => ({ endpoint: sub.endpoint, keys: sub.keys }),
      unsubscribe: async () => {
        localStorage.removeItem("e2e-push-sub");
        return true;
      },
    });
    const registration = {
      pushManager: {
        getSubscription: async () => (stored() ? handle() : null),
        subscribe: async () => {
          localStorage.setItem("e2e-push-sub", "1");
          return handle();
        },
      },
    };
    Object.defineProperty(navigator.serviceWorker, "ready", {
      get: () => Promise.resolve(registration),
    });
  }, A_SUB);
  page = await context.newPage();
});

test.afterAll(async () => {
  await context?.close();
});

const device = () =>
  page.getByRole("switch", {
    name: "Recevoir les notifications sur cet appareil",
  });

test("the permission is asked only after the click, then the device is registered and a test push is sent", async () => {
  await page.goto("/#/settings?tab=notifications");
  await expect(device()).toBeVisible();
  await expect(device()).not.toBeChecked();
  expect(
    await page.evaluate(
      () =>
        (window as never as { __permissionCalls: number }).__permissionCalls,
    ),
  ).toBe(0);

  const registered = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/push/subscriptions") &&
      r.request().method() === "POST",
  );
  await device().click();
  expect((await registered).status()).toBe(204);
  await expect(device()).toBeChecked();
  expect(
    await page.evaluate(
      () =>
        (window as never as { __permissionCalls: number }).__permissionCalls,
    ),
  ).toBe(1);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  const listed = await people.a.get("/api/push/subscriptions");
  expect(
    listed.json<{ subscriptions: unknown[] }>().subscriptions,
  ).toHaveLength(1);

  const sent = page.waitForResponse((r) => r.url().endsWith("/api/push/test"));
  await page
    .getByRole("button", { name: "Envoyer une notification de test" })
    .click();
  const answer = await sent;
  expect(answer.status()).toBe(200);
  expect(await answer.json()).toEqual({ sent: 1, failed: 0 });
  await expect(page.getByText("Notification de test envoyée.")).toBeVisible();
});

test("user B cannot remove user A's subscription", async () => {
  const before = await people.a.get("/api/push/subscriptions");
  expect(
    before.json<{ subscriptions: unknown[] }>().subscriptions,
  ).toHaveLength(1);

  // B naming A's endpoint: the delete is scoped to B's own rows (204, no effect).
  const removal = await people.b.delete("/api/push/subscriptions", {
    json: { endpoint: A_SUB.endpoint },
  });
  expect(removal.status).toBe(204);
  const after = await people.a.get("/api/push/subscriptions");
  expect(after.json<{ subscriptions: unknown[] }>().subscriptions).toHaveLength(
    1,
  );

  // B registering A's endpoint is refused, never a re-assignment.
  const takeover = await people.b.post("/api/push/subscriptions", A_SUB);
  expect(takeover.status).toBe(409);
  expect(
    (await people.b.get("/api/push/subscriptions")).json<{
      subscriptions: unknown[];
    }>().subscriptions,
  ).toHaveLength(0);
  expect(
    (await people.a.get("/api/push/subscriptions")).json<{
      subscriptions: unknown[];
    }>().subscriptions,
  ).toHaveLength(1);
});

test("the trigger switches persist after a reload", async () => {
  await page.goto("/#/settings?tab=notifications");
  const mail = page.getByRole("switch", { name: "Nouveaux courriels" });
  const overdue = page.getByRole("switch", {
    name: "Résumé quotidien des tâches en retard",
  });
  await expect(mail).toBeChecked();

  for (const sw of [mail, overdue]) {
    const saved = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/push/prefs") && r.request().method() === "PUT",
    );
    await sw.click();
    expect((await saved).status()).toBe(200);
  }
  await expect(mail).not.toBeChecked();

  await page.reload();
  await expect(mail).not.toBeChecked();
  await expect(overdue).not.toBeChecked();
  await expect(
    page.getByRole("switch", { name: "Invitations à un événement" }),
  ).toBeChecked();
});

test("turning the device off unregisters it", async () => {
  await page.goto("/#/settings?tab=notifications");
  await expect(device()).toBeChecked();
  const removed = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/push/subscriptions") &&
      r.request().method() === "DELETE",
  );
  await device().click();
  expect((await removed).status()).toBe(204);
  await expect(device()).not.toBeChecked();
  const listed = await people.a.get("/api/push/subscriptions");
  expect(
    listed.json<{ subscriptions: unknown[] }>().subscriptions,
  ).toHaveLength(0);
});
