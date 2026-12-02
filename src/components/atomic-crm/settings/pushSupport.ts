import type { PushSubscriptionInput } from "./settingsApi";

/** Why this browser cannot (yet) receive push, or `ok` when it can ask. */
export type PushSupport = "ok" | "unsupported" | "ios-install" | "denied";

const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const isInstalled = () =>
  (navigator as { standalone?: boolean }).standalone === true ||
  window.matchMedia?.("(display-mode: standalone)").matches === true;

/** Read at render time, never cached: the person may change the permission in the browser. */
export const readPushSupport = (): PushSupport => {
  // iOS Safari only exposes push to an installed web app, so tell the two cases apart first.
  if (isIos() && !isInstalled()) return "ios-install";
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  )
    return "unsupported";
  return Notification.permission === "denied" ? "denied" : "ok";
};

const toBytes = (base64url: string) => {
  const padded = base64url.padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

const registration = () => navigator.serviceWorker.ready;

/** The subscription of this browser, or null. */
export const currentSubscription = async () =>
  (await registration()).pushManager.getSubscription();

/**
 * Asks the permission, then subscribes. Must be called straight from a click:
 * the permission prompt is only allowed after a user gesture. Resolves to the
 * subscription to register on the server, or null when the person said no.
 */
export const subscribeThisDevice = async (
  publicKey: () => Promise<string>,
): Promise<PushSubscriptionInput | null> => {
  if ((await Notification.requestPermission()) !== "granted") return null;
  const subscription = await (
    await registration()
  ).pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: toBytes(await publicKey()),
  });
  const { endpoint, keys } = subscription.toJSON() as {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };
  return { endpoint, keys };
};
