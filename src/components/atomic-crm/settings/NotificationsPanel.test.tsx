import { CoreAdminContext, memoryStore } from "ra-core";
import { afterEach, beforeEach, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { Toaster } from "@/components/ui/sonner";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { NotificationsPanel } from "./NotificationsPanel";
import type { PushPrefs, SettingsApi } from "./settingsApi";

const PUBLIC_KEY = "BAQ";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1";

type Boundary = {
  userAgent?: string;
  standalone?: boolean;
  permission?: NotificationPermission;
  answer?: NotificationPermission;
  subscribed?: boolean;
  support?: boolean;
};

/** Stands in for the browser's push surface; returns what the panel did to it. */
const stubBrowser = ({
  userAgent,
  standalone = false,
  permission = "default",
  answer = "granted",
  subscribed = false,
  support = true,
}: Boundary = {}) => {
  const endpoint = "https://push.example.test/abc";
  const subscription = {
    endpoint,
    toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }),
    unsubscribe: async () => {
      current = null;
      return true;
    },
  };
  let current: unknown = subscribed ? subscription : null;
  const pushManager = {
    getSubscription: async () => current,
    subscribe: vi.fn(async () => (current = subscription)),
  };
  const requestPermission = vi.fn(async () => answer);
  if (userAgent)
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  Object.defineProperty(navigator, "standalone", {
    configurable: true,
    value: standalone,
  });
  if (support) {
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager }) },
    });
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal(
      "Notification",
      Object.assign(function () {}, { permission, requestPermission }),
    );
  } else {
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: undefined,
    });
    // `"serviceWorker" in navigator` stays true on the stub: remove it for real.
    Reflect.deleteProperty(navigator, "serviceWorker");
    vi.stubGlobal("PushManager", undefined);
    Reflect.deleteProperty(window, "PushManager");
    Reflect.deleteProperty(window, "Notification");
  }
  return { pushManager, requestPermission };
};

const sha256Hex = async (text: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");

const memoryApi = (over: Partial<SettingsApi> = {}) => {
  let prefs: PushPrefs = {
    mail: true,
    invitation: true,
    reminder: true,
    overdue: true,
  };
  const api = {
    pushPublicKey: vi.fn(async () => PUBLIC_KEY),
    subscribePush: vi.fn(async () => {}),
    unsubscribePush: vi.fn(async () => {}),
    pushDeviceHashes: vi.fn(async () => [] as string[]),
    pushPrefs: vi.fn(async () => prefs),
    savePushPrefs: vi.fn(async (next: PushPrefs) => (prefs = next)),
    testPush: vi.fn(async () => ({ sent: 1, failed: 0 })),
    ...over,
  };
  return api as typeof api & SettingsApi;
};

const renderPanel = (api: SettingsApi) =>
  render(
    <CoreAdminContext i18nProvider={i18nProvider} store={memoryStore()}>
      <NotificationsPanel api={api} />
      <Toaster />
    </CoreAdminContext>,
  );

describe("notifications panel", () => {
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addListener: () => {},
      removeListener: () => {},
    })) as never;
  });
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("explains that this browser cannot do notifications", async () => {
    stubBrowser({ support: false });
    await renderPanel(memoryApi());

    await expect
      .element(page.getByText("Ce navigateur ne gère pas les notifications."))
      .toBeVisible();
    expect(page.getByRole("switch").elements()).toHaveLength(0);
  });

  it("asks an iPhone visitor to add COSMO CRM to the home screen", async () => {
    stubBrowser({ userAgent: IPHONE, standalone: false });
    await renderPanel(memoryApi());

    await expect
      .element(page.getByText(/Ajoutez COSMO CRM à l'écran d'accueil/))
      .toBeVisible();
    expect(page.getByRole("switch").elements()).toHaveLength(0);
  });

  it("tells how to re-enable notifications when they are blocked", async () => {
    stubBrowser({ permission: "denied" });
    await renderPanel(memoryApi());

    await expect
      .element(page.getByText(/Les notifications sont bloquées/))
      .toBeVisible();
    expect(page.getByRole("switch").elements()).toHaveLength(0);
  });

  it("shows the device switch off, without the test button, until it is turned on", async () => {
    stubBrowser();
    await renderPanel(memoryApi());

    await expect
      .element(page.getByRole("switch", { name: /cet appareil/ }))
      .not.toBeChecked();
    expect(
      page
        .getByRole("button", { name: "Envoyer une notification de test" })
        .elements(),
    ).toHaveLength(0);
  });

  it("does not ask for the permission until the person clicks", async () => {
    const browser = stubBrowser();
    const api = memoryApi();
    await renderPanel(api);
    await expect
      .element(page.getByRole("switch", { name: /cet appareil/ }))
      .toBeVisible();
    expect(browser.requestPermission).not.toHaveBeenCalled();

    await page.getByRole("switch", { name: /cet appareil/ }).click();

    await expect
      .element(page.getByRole("switch", { name: /cet appareil/ }))
      .toBeChecked();
    expect(browser.requestPermission).toHaveBeenCalledTimes(1);
    expect(api.subscribePush).toHaveBeenCalledWith({
      endpoint: "https://push.example.test/abc",
      keys: { p256dh: "p", auth: "a" },
    });
  });

  it("stays off when the person refuses the permission", async () => {
    stubBrowser({ answer: "denied" });
    const api = memoryApi();
    await renderPanel(api);

    await page.getByRole("switch", { name: /cet appareil/ }).click();

    await expect
      .element(page.getByRole("switch", { name: /cet appareil/ }))
      .not.toBeChecked();
    expect(api.subscribePush).not.toHaveBeenCalled();
  });

  it("says so when this device's push state cannot be read", async () => {
    const { pushManager } = stubBrowser({
      subscribed: true,
      permission: "granted",
    });
    pushManager.getSubscription = async () => {
      throw new Error("service worker down");
    };
    await renderPanel(memoryApi());

    await expect
      .element(page.getByText("La demande a échoué. Réessayez."))
      .toBeVisible();
  });

  it("shows the on state and turns this device off", async () => {
    stubBrowser({ subscribed: true, permission: "granted" });
    const api = memoryApi();
    await renderPanel(api);

    const device = page.getByRole("switch", { name: /cet appareil/ });
    await expect.element(device).toBeChecked();
    await device.click();

    await expect.element(device).not.toBeChecked();
    expect(api.unsubscribePush).toHaveBeenCalledWith(
      "https://push.example.test/abc",
    );
  });

  it("saves a trigger switch so it survives a reload", async () => {
    stubBrowser();
    const api = memoryApi();
    const screen = await renderPanel(api);
    const mail = page.getByRole("switch", { name: "Nouveaux courriels" });
    await expect.element(mail).toBeChecked();

    await mail.click();
    await expect.element(mail).not.toBeChecked();
    await screen.unmount();
    await renderPanel(api);

    await expect
      .element(page.getByRole("switch", { name: "Nouveaux courriels" }))
      .not.toBeChecked();
    expect(api.savePushPrefs).toHaveBeenCalledWith({
      mail: false,
      invitation: true,
      reminder: true,
      overdue: true,
    });
  });

  it("sends a test notification from the test button", async () => {
    stubBrowser({ subscribed: true, permission: "granted" });
    const api = memoryApi();
    await renderPanel(api);

    await page
      .getByRole("button", { name: "Envoyer une notification de test" })
      .click();

    await expect
      .element(page.getByText("Notification de test envoyée."))
      .toBeVisible();
    expect(api.testPush).toHaveBeenCalledTimes(1);
  });

  describe("resync on open", () => {
    const ENDPOINT = "https://push.example.test/abc";

    it("re-posts a browser subscription the server does not know", async () => {
      stubBrowser({ subscribed: true, permission: "granted" });
      const api = memoryApi();
      await renderPanel(api);

      await expect
        .element(page.getByRole("switch", { name: /cet appareil/ }))
        .toBeChecked();
      await vi.waitFor(() =>
        expect(api.subscribePush).toHaveBeenCalledWith({
          endpoint: ENDPOINT,
          keys: { p256dh: "p", auth: "a" },
        }),
      );
    });

    it("does not re-post a subscription the server already lists", async () => {
      stubBrowser({ subscribed: true, permission: "granted" });
      localStorage.setItem("crm.push.endpoint", ENDPOINT);
      const api = memoryApi({
        pushDeviceHashes: vi.fn(async () => [await sha256Hex(ENDPOINT)]),
      });
      await renderPanel(api);

      await expect
        .element(page.getByRole("switch", { name: /cet appareil/ }))
        .toBeChecked();
      expect(api.subscribePush).not.toHaveBeenCalled();
    });

    it("re-posts when other devices share the push host but this one is not listed", async () => {
      stubBrowser({ subscribed: true, permission: "granted" });
      localStorage.setItem("crm.push.endpoint", ENDPOINT);
      const api = memoryApi({
        pushDeviceHashes: vi.fn(async () => [
          await sha256Hex("https://push.example.test/other-1"),
          await sha256Hex("https://push.example.test/other-2"),
        ]),
      });
      await renderPanel(api);

      await vi.waitFor(() => expect(api.subscribePush).toHaveBeenCalled());
    });

    it("keeps the switch on when the resync call fails", async () => {
      stubBrowser({ subscribed: true, permission: "granted" });
      const api = memoryApi({
        subscribePush: vi.fn(async () => {
          throw new Error("offline");
        }),
      });
      await renderPanel(api);

      await vi.waitFor(() => expect(api.subscribePush).toHaveBeenCalled());
      await expect
        .element(page.getByRole("switch", { name: /cet appareil/ }))
        .toBeChecked();
    });

    it("deletes this device's server row when the browser lost its subscription", async () => {
      stubBrowser({ subscribed: false, permission: "granted" });
      localStorage.setItem("crm.push.endpoint", ENDPOINT);
      const api = memoryApi();
      await renderPanel(api);

      await vi.waitFor(() =>
        expect(api.unsubscribePush).toHaveBeenCalledWith(ENDPOINT),
      );
      await expect
        .element(page.getByRole("switch", { name: /cet appareil/ }))
        .not.toBeChecked();
      expect(localStorage.getItem("crm.push.endpoint")).toBeNull();
    });

    it.each(["default", "denied"] as const)(
      "writes nothing and never asks when the permission is %s",
      async (permission) => {
        const browser = stubBrowser({ subscribed: true, permission });
        localStorage.setItem("crm.push.endpoint", ENDPOINT);
        const api = memoryApi();
        await renderPanel(api);
        await expect
          .element(page.getByRole("heading", { name: "Notifications" }))
          .toBeVisible();

        expect(browser.requestPermission).not.toHaveBeenCalled();
        expect(api.subscribePush).not.toHaveBeenCalled();
        expect(api.unsubscribePush).not.toHaveBeenCalled();
      },
    );
  });
});
