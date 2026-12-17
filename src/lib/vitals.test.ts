import { describe, expect, it, vi } from "vitest";

import {
  createVitalsReporter,
  screenPatternOf,
  sendVitalsBatch,
  startVitals,
  type Observe,
  type VitalsBatch,
} from "./vitals";

const asEntry = (value: object) => value as unknown as PerformanceEntry;

describe("screen patterns", () => {
  it("keeps a route shape and drops the query, the fragment and dynamic ids", () => {
    expect(screenPatternOf("/contacts/42?tab=deals#note")).toBe(
      "/contacts/:id",
    );
    expect(
      screenPatternOf("/quotes/123e4567-e89b-12d3-a456-426614174000"),
    ).toBe("/quotes/:id");
    expect(screenPatternOf("/files/abcdefghijklmnopqrstuvwxyz")).toBe(
      "/files/:id",
    );
    expect(screenPatternOf("/deals/abc")).toBe("/deals/abc");
    expect(screenPatternOf("/")).toBe("/");
  });

  it("refuses an absolute URL or a protocol-relative path and caps the length", () => {
    expect(screenPatternOf("https://evil.example/phish")).toBe("/");
    expect(screenPatternOf("//evil.example/phish")).toBe("/");
    expect(screenPatternOf(`/${"a/".repeat(250)}`)).toHaveLength(200);
  });
});

describe("vitals reporter", () => {
  it("collects INP, LCP and CLS and sends one batch per page view", () => {
    const observers = new Map<string, (entries: PerformanceEntry[]) => void>();
    const observe: Observe = (type, onEntries) => {
      observers.set(type, onEntries);
      return () => observers.delete(type);
    };
    const sent: VitalsBatch[] = [];
    const reporter = createVitalsReporter({
      observe,
      screen: () => "/contacts/42?tab=deals",
      send: (batch) => sent.push(batch),
    });

    observers.get("event")!([
      asEntry({ duration: 80, interactionId: 1, startTime: 10 }),
      asEntry({ duration: 320, interactionId: 2, startTime: 20 }),
      asEntry({ duration: 900, interactionId: 0, startTime: 30 }),
    ]);
    observers.get("largest-contentful-paint")!([
      asEntry({ startTime: 1200, name: "p" }),
      asEntry({ startTime: 2600, name: "img" }),
    ]);
    observers.get("layout-shift")!([
      asEntry({ value: 0.125, hadRecentInput: false }),
      asEntry({ value: 1, hadRecentInput: true }),
      asEntry({ value: 0.25, hadRecentInput: false }),
    ]);

    reporter.flush();
    reporter.flush();

    expect(sent).toEqual([
      {
        screen: "/contacts/:id",
        metrics: [
          { name: "INP", value: 320 },
          { name: "LCP", value: 2600 },
          { name: "CLS", value: 0.375 },
        ],
      },
    ]);
  });

  it("sends nothing without a measurement and never throws when the transport fails", () => {
    const observe: Observe = () => () => {};
    const sent: VitalsBatch[] = [];
    const idle = createVitalsReporter({
      observe,
      screen: () => "/",
      send: (batch) => sent.push(batch),
    });
    expect(() => idle.flush()).not.toThrow();
    expect(sent).toEqual([]);

    const failing = createVitalsReporter({
      observe,
      screen: () => "/",
      send: () => {
        throw new Error("network down");
      },
    });
    expect(() => failing.flush()).not.toThrow();
  });

  it("stops observing and sending after stop", () => {
    const observers = new Map<string, (entries: PerformanceEntry[]) => void>();
    const observe: Observe = (type, onEntries) => {
      observers.set(type, onEntries);
      return () => observers.delete(type);
    };
    const sent: VitalsBatch[] = [];
    const reporter = createVitalsReporter({
      observe,
      screen: () => "/",
      send: (batch) => sent.push(batch),
    });
    reporter.stop();
    expect(observers.size).toBe(0);
    reporter.flush();
    expect(sent).toEqual([]);
  });

  it("flushes once when the page hides or goes away, then stops listening", () => {
    const observers = new Map<string, (entries: PerformanceEntry[]) => void>();
    const observe: Observe = (type, onEntries) => {
      observers.set(type, onEntries);
      return () => observers.delete(type);
    };
    const target = () => {
      const listeners = new Map<string, Set<() => void>>();
      return {
        listeners,
        addEventListener(type: string, listener: () => void) {
          const set = listeners.get(type) ?? new Set<() => void>();
          set.add(listener);
          listeners.set(type, set);
        },
        removeEventListener(type: string, listener: () => void) {
          listeners.get(type)?.delete(listener);
        },
        emit(type: string) {
          for (const listener of listeners.get(type) ?? []) listener();
        },
      };
    };
    const win = { ...target(), location: { pathname: "/deals/42?tab=x" } };
    const doc = {
      ...target(),
      visibilityState: "visible" as DocumentVisibilityState,
    };
    const sent: VitalsBatch[] = [];

    const cleanup = startVitals({
      win,
      doc,
      observe,
      send: (batch) => sent.push(batch),
    });
    observers.get("largest-contentful-paint")!([
      asEntry({ startTime: 1000 }),
    ]);
    doc.visibilityState = "hidden";
    doc.emit("visibilitychange");
    win.emit("pagehide");

    expect(sent).toEqual([
      { screen: "/deals/:id", metrics: [{ name: "LCP", value: 1000 }] },
    ]);
    cleanup();
    expect(observers.size).toBe(0);
    expect(doc.listeners.get("visibilitychange")?.size ?? 0).toBe(0);
    expect(win.listeners.get("pagehide")?.size ?? 0).toBe(0);
  });
});

describe("vitals transport", () => {
  it("prefers a Beacon carrying the JSON batch", async () => {
    const batch = { screen: "/", metrics: [{ name: "LCP" as const, value: 1 }] };
    const beacon = vi.fn((_url: string, _data?: BodyInit | null) => true);
    const fetchImpl = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(null, { status: 204 }),
    );

    sendVitalsBatch(batch, { beacon, fetchImpl });

    expect(beacon).toHaveBeenCalledTimes(1);
    const [url, data] = beacon.mock.calls[0]!;
    expect(url).toBe("/api/vitals");
    expect(data).toBeInstanceOf(Blob);
    expect((data as Blob).type).toBe("application/json");
    await expect((data as Blob).text()).resolves.toBe(JSON.stringify(batch));
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("falls back to a keepalive fetch when the Beacon declines", () => {
    const batch = { screen: "/", metrics: [{ name: "CLS" as const, value: 0 }] };
    const fetchImpl = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(null, { status: 204 }),
    );

    sendVitalsBatch(batch, { beacon: () => false, fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/vitals");
    expect(init).toMatchObject({
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: { "content-type": "application/json" },
    });
    expect(JSON.parse(String(init?.body))).toEqual(batch);
  });

  it("does nothing, and does not throw, without a transport", () => {
    expect(() =>
      sendVitalsBatch(
        { screen: "/", metrics: [{ name: "INP", value: 1 }] },
        { beacon: null, fetchImpl: null },
      ),
    ).not.toThrow();
  });
});
