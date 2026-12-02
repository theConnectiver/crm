// Pure logic of the service worker push handlers. No access to `self`: the
// worker (src/sw.ts) passes in what is needed, so this stays unit-testable.

export const FALLBACK_TITLE = "COSMO CRM";
export const FALLBACK_BODY = "Nouvelle notification";
export const MAX_PAYLOAD_BYTES = 4096;
export const MAX_FIELD_LENGTH = 300;
const ICON = "/appIcon/192.png";
const BADGE = "/appIcon/72.png";

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag?: string;
};

export type NotificationSpec = {
  title: string;
  options: {
    body: string;
    icon: string;
    badge: string;
    tag?: string;
    data: { url: string };
  };
};

// Only same-origin relative paths ("/x"); "//host", "/\host", "javascript:" and
// absolute URLs fall back to the app root.
export const sanitizeUrl = (value: unknown): string => {
  if (typeof value !== "string" || value.length > 2048) return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  if (value.includes("\\") || /\s/.test(value)) return "/";
  return value;
};

const asText = (value: unknown, fallback: string): string =>
  typeof value === "string" && value.trim()
    ? value.trim().slice(0, MAX_FIELD_LENGTH)
    : fallback;

// Never throws: a missing, oversize or malformed payload yields the fallback.
export const parsePushPayload = (
  raw: string | null | undefined,
): PushPayload => {
  let data: Record<string, unknown> = {};
  if (raw && raw.length <= MAX_PAYLOAD_BYTES) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      // keep the fallback
    }
  }
  const tag = asText(data.tag, "");
  return {
    title: asText(data.title, FALLBACK_TITLE),
    body: asText(data.body, FALLBACK_BODY),
    url: sanitizeUrl(data.url),
    ...(tag ? { tag } : {}),
  };
};

export const buildNotification = (
  raw: string | null | undefined,
): NotificationSpec => {
  const { title, body, url, tag } = parsePushPayload(raw);
  return {
    title,
    options: {
      body,
      icon: ICON,
      badge: BADGE,
      ...(tag ? { tag } : {}),
      data: { url },
    },
  };
};

type ShowTarget = {
  showNotification: (
    title: string,
    options: NotificationSpec["options"],
  ) => Promise<void>;
};

// Always shows a notification: iOS revokes subscriptions after a silent push.
export const handlePush = (
  registration: ShowTarget,
  raw: string | null | undefined,
): Promise<void> => {
  let spec: NotificationSpec;
  try {
    spec = buildNotification(raw);
  } catch {
    spec = buildNotification(null);
  }
  return registration.showNotification(spec.title, spec.options);
};

type WindowLike = {
  url: string;
  focus: () => Promise<unknown>;
  navigate?: (url: string) => Promise<unknown>;
};

type Clients = {
  matchAll: (o: {
    type: "window";
    includeUncontrolled: true;
  }) => Promise<readonly WindowLike[]>;
  openWindow: (url: string) => Promise<unknown>;
};

// Focus an existing window of this origin and navigate it, else open one.
export const handleNotificationClick = async (
  clients: Clients,
  origin: string,
  rawUrl: unknown,
): Promise<void> => {
  const target = new URL(sanitizeUrl(rawUrl), origin).href;
  const windows = await clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const existing = windows.find((w) => new URL(w.url).origin === origin);
  if (existing) {
    try {
      await existing.focus();
    } catch {
      // focus is best effort; navigation below still matters
    }
    try {
      if (existing.navigate) {
        await existing.navigate(target);
        return;
      }
    } catch {
      // uncontrolled window or no navigate support: open a fresh one below
    }
  }
  await clients.openWindow(target);
};
