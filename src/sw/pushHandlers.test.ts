import { describe, expect, it, vi } from "vitest";
import {
  FALLBACK_BODY,
  FALLBACK_TITLE,
  handleNotificationClick,
  handlePush,
  parsePushPayload,
  sanitizeUrl,
} from "./pushHandlers";

describe("parsePushPayload", () => {
  it("reads title, body, url and tag from a valid payload", () => {
    const raw = JSON.stringify({
      title: "T",
      body: "B",
      url: "/tasks",
      tag: "x",
    });
    expect(parsePushPayload(raw)).toEqual({
      title: "T",
      body: "B",
      url: "/tasks",
      tag: "x",
    });
  });

  it("falls back per missing field", () => {
    expect(parsePushPayload(JSON.stringify({ title: "Only" }))).toEqual({
      title: "Only",
      body: FALLBACK_BODY,
      url: "/",
    });
  });

  it.each([null, undefined, "", "not json", "[1]", "42", "null"])(
    "returns the generic notification for %j",
    (raw) => {
      expect(parsePushPayload(raw)).toEqual({
        title: FALLBACK_TITLE,
        body: FALLBACK_BODY,
        url: "/",
      });
    },
  );

  it("ignores an oversize payload", () => {
    const raw = JSON.stringify({ title: "x".repeat(10000) });
    expect(parsePushPayload(raw).title).toBe(FALLBACK_TITLE);
  });

  it("truncates a long field", () => {
    const raw = JSON.stringify({ body: "y".repeat(1000) });
    expect(parsePushPayload(raw).body).toHaveLength(300);
  });
});

describe("sanitizeUrl", () => {
  it("keeps a same-origin relative path with query and hash", () => {
    expect(sanitizeUrl("/contacts/3?tab=notes#a")).toBe(
      "/contacts/3?tab=notes#a",
    );
  });

  it("keeps an encoded double slash as a same-origin path", () => {
    expect(sanitizeUrl("/%2F%2Fevil")).toBe("/%2F%2Fevil");
  });

  it.each([
    "https://evil.example/x",
    "//evil.example",
    "/\\evil.example",
    "\\evil",
    "javascript:alert(1)",
    "contacts",
    "",
    "/a\nb",
    42,
    undefined,
  ])("rejects %j", (value) => {
    expect(sanitizeUrl(value)).toBe("/");
  });
});

describe("handlePush", () => {
  it("shows the notification built from the payload", async () => {
    const showNotification = vi.fn().mockResolvedValue(undefined);
    await handlePush(
      { showNotification },
      JSON.stringify({
        title: "Rappel",
        body: "Appeler Max",
        url: "/tasks",
        tag: "t1",
      }),
    );
    expect(showNotification).toHaveBeenCalledWith("Rappel", {
      body: "Appeler Max",
      icon: "/appIcon/192.png",
      badge: "/appIcon/72.png",
      tag: "t1",
      data: { url: "/tasks" },
    });
  });

  it.each([undefined, "garbage", "{}"])(
    "still shows a generic notification for %j",
    async (raw) => {
      const showNotification = vi.fn().mockResolvedValue(undefined);
      await handlePush({ showNotification }, raw);
      expect(showNotification).toHaveBeenCalledTimes(1);
      expect(showNotification.mock.calls[0][0]).toBe(FALLBACK_TITLE);
      expect(showNotification.mock.calls[0][1].body).toBe(FALLBACK_BODY);
    },
  );
});

describe("handleNotificationClick", () => {
  const origin = "https://crm.example";
  const makeClients = (windows: { url: string }[]) => {
    const wins = windows.map((w) => ({
      ...w,
      focus: vi.fn().mockResolvedValue(undefined),
      navigate: vi.fn().mockResolvedValue(undefined),
    }));
    return {
      wins,
      clients: {
        matchAll: vi.fn().mockResolvedValue(wins),
        openWindow: vi.fn().mockResolvedValue(undefined),
      },
    };
  };

  it("focuses and navigates an existing window of the app", async () => {
    const { wins, clients } = makeClients([
      { url: "https://other.example/" },
      { url: `${origin}/contacts` },
    ]);
    await handleNotificationClick(clients, origin, "/tasks");
    expect(wins[1].focus).toHaveBeenCalled();
    expect(wins[1].navigate).toHaveBeenCalledWith(`${origin}/tasks`);
    expect(clients.openWindow).not.toHaveBeenCalled();
  });

  it("navigates an existing window to a deep link with a query", async () => {
    const { wins, clients } = makeClients([{ url: `${origin}/contacts` }]);
    await handleNotificationClick(
      clients,
      origin,
      "/calendar?date=2026-12-10&event=inv1",
    );
    expect(wins[0].navigate).toHaveBeenCalledWith(
      `${origin}/calendar?date=2026-12-10&event=inv1`,
    );
  });

  it("opens a window when none is open", async () => {
    const { clients } = makeClients([]);
    await handleNotificationClick(clients, origin, "/tasks");
    expect(clients.openWindow).toHaveBeenCalledWith(`${origin}/tasks`);
  });

  it("opens the app root instead of a foreign url", async () => {
    const { clients } = makeClients([]);
    await handleNotificationClick(clients, origin, "//evil.example/x");
    expect(clients.openWindow).toHaveBeenCalledWith(`${origin}/`);
  });

  it("opens the target when the existing window has no navigate", async () => {
    const win = {
      url: `${origin}/contacts`,
      focus: vi.fn().mockResolvedValue(undefined),
    };
    const clients = {
      matchAll: vi.fn().mockResolvedValue([win]),
      openWindow: vi.fn().mockResolvedValue(undefined),
    };
    await handleNotificationClick(clients, origin, "/tasks");
    expect(clients.openWindow).toHaveBeenCalledWith(`${origin}/tasks`);
  });

  it("opens the target when navigate rejects on an uncontrolled window", async () => {
    const win = {
      url: `${origin}/contacts`,
      focus: vi.fn().mockResolvedValue(undefined),
      navigate: vi.fn().mockRejectedValue(new TypeError("uncontrolled")),
    };
    const clients = {
      matchAll: vi.fn().mockResolvedValue([win]),
      openWindow: vi.fn().mockResolvedValue(undefined),
    };
    await handleNotificationClick(clients, origin, "/tasks");
    expect(clients.openWindow).toHaveBeenCalledWith(`${origin}/tasks`);
  });

  it("still navigates the existing window when focus rejects", async () => {
    const win = {
      url: `${origin}/contacts`,
      focus: vi.fn().mockRejectedValue(new Error("no focus")),
      navigate: vi.fn().mockResolvedValue(undefined),
    };
    const clients = {
      matchAll: vi.fn().mockResolvedValue([win]),
      openWindow: vi.fn().mockResolvedValue(undefined),
    };
    await handleNotificationClick(clients, origin, "/tasks");
    expect(win.navigate).toHaveBeenCalledWith(`${origin}/tasks`);
    expect(clients.openWindow).not.toHaveBeenCalled();
  });
});
