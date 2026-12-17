import { currentSubscription } from "./pushSupport";
import type { SettingsApi } from "./settingsApi";

const KEY = "crm.push.endpoint";

/** The endpoint this browser last registered on the server, if any. */
export const rememberedEndpoint = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export const rememberEndpoint = (endpoint: string | null) => {
  try {
    if (endpoint) localStorage.setItem(KEY, endpoint);
    else localStorage.removeItem(KEY);
  } catch (error) {
    // Storage blocked: the resync then only relies on the server's device list.
    console.warn("push resync: could not remember the endpoint", error);
  }
};

const sha256Hex = async (text: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");

/**
 * Brings the server back in line with the browser. Never asks for the
 * permission: call it only once it is already granted. Resolves to whether
 * this browser holds a push subscription.
 */
export const resyncPushDevice = async (
  api: Pick<
    SettingsApi,
    "pushDeviceHashes" | "subscribePush" | "unsubscribePush"
  >,
): Promise<boolean> => {
  const sub = await currentSubscription();
  const remembered = rememberedEndpoint();
  if (!sub) {
    if (remembered) {
      await api.unsubscribePush(remembered);
      rememberEndpoint(null);
    }
    return false;
  }
  if (
    remembered !== sub.endpoint ||
    !(await api.pushDeviceHashes()).includes(await sha256Hex(sub.endpoint))
  ) {
    const { endpoint, keys } = sub.toJSON() as {
      endpoint: string;
      keys: { p256dh: string; auth: string };
    };
    await api.subscribePush({ endpoint, keys });
    rememberEndpoint(endpoint);
  }
  return true;
};
