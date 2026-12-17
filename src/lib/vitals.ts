export type VitalName = "INP" | "LCP" | "CLS";
export type VitalMetric = { name: VitalName; value: number };
export type VitalsBatch = { screen: string; metrics: VitalMetric[] };

/** Field data budgets (ms, except CLS which is unitless). */
export const VITALS_BUDGETS: Record<VitalName, number> = {
  INP: 150,
  LCP: 2500,
  CLS: 0.05,
};

const SCREEN_MAX = 200;
const DYNAMIC_SEGMENT =
  /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9_-]{20,})$/i;

/**
 * A route pattern, never a full URL: no query, no fragment, and a dynamic
 * segment (a number, a UUID or a long opaque id) becomes `:id`.
 */
export const screenPatternOf = (input: string): string => {
  const path = (input.split(/[?#]/, 1)[0] ?? "/") || "/";
  if (!path.startsWith("/") || path.startsWith("//")) return "/";
  const parts = path
    .split("/")
    .filter(Boolean)
    .map((part) => (DYNAMIC_SEGMENT.test(part) ? ":id" : part));
  return `/${parts.join("/")}`.slice(0, SCREEN_MAX);
};

/** Subscribe to one performance entry type; returns its unsubscribe function. */
export type Observe = (
  type: string,
  onEntries: (entries: PerformanceEntry[]) => void,
) => () => void;

const observePerformance: Observe = (type, onEntries) => {
  if (typeof PerformanceObserver === "undefined") return () => {};
  try {
    const observer = new PerformanceObserver((list) =>
      onEntries(list.getEntries()),
    );
    observer.observe({ type, buffered: true } as PerformanceObserverInit);
    return () => observer.disconnect();
  } catch {
    return () => {};
  }
};

type LayoutShiftEntry = PerformanceEntry & {
  value?: number;
  hadRecentInput?: boolean;
};

type InteractionEntry = PerformanceEntry & {
  duration?: number;
  interactionId?: number;
};

/**
 * Collect the metrics of one page view. `flush` sends at most one batch and
 * never throws into the page.
 */
export function createVitalsReporter({
  send,
  screen,
  observe = observePerformance,
}: {
  send: (batch: VitalsBatch) => void;
  screen: () => string;
  observe?: Observe;
}) {
  let inp = 0;
  let lcp = 0;
  let cls = 0;
  let hasInp = false;
  let hasLcp = false;
  let hasCls = false;
  let sent = false;
  let stopped = false;

  const stopInp = observe("event", (entries) => {
    for (const entry of entries) {
      const event = entry as InteractionEntry;
      if (
        typeof event.duration === "number" &&
        (event.interactionId ?? 0) > 0
      ) {
        inp = Math.max(inp, event.duration);
        hasInp = true;
      }
    }
  });
  const stopLcp = observe("largest-contentful-paint", (entries) => {
    for (const entry of entries) {
      lcp = entry.startTime;
      hasLcp = true;
    }
  });
  const stopCls = observe("layout-shift", (entries) => {
    for (const entry of entries) {
      const shift = entry as LayoutShiftEntry;
      if (
        typeof shift.value === "number" &&
        shift.hadRecentInput !== true
      ) {
        cls += shift.value;
        hasCls = true;
      }
    }
  });

  const flush = () => {
    if (stopped || sent) return;
    const metrics: VitalMetric[] = [];
    if (hasInp) metrics.push({ name: "INP", value: inp });
    if (hasLcp) metrics.push({ name: "LCP", value: lcp });
    if (hasCls) metrics.push({ name: "CLS", value: cls });
    if (metrics.length === 0) return;
    sent = true;
    try {
      send({ screen: screenPatternOf(screen()), metrics });
    } catch {
      // Never break the page because a measurement could not be sent.
    }
  };

  return {
    flush,
    stop: () => {
      stopped = true;
      stopInp();
      stopLcp();
      stopCls();
    },
  };
}

type VitalsWindow = {
  location?: { pathname: string };
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
};

type VitalsDocument = {
  visibilityState?: DocumentVisibilityState;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
};

type Beacon = (url: string, data?: BodyInit | null) => boolean;
type FetchImpl = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type SendVitalsOptions = {
  url?: string;
  beacon?: Beacon | null;
  fetchImpl?: FetchImpl | null;
};

/**
 * Send one batch even as the page goes away: a Beacon when the browser has
 * one, otherwise a keepalive fetch. A missing transport is not an error.
 */
export const sendVitalsBatch = (
  batch: VitalsBatch,
  { url = "/api/vitals", beacon, fetchImpl }: SendVitalsOptions = {},
): void => {
  try {
    const body = JSON.stringify(batch);
    const sendBeacon =
      beacon !== undefined
        ? beacon
        : typeof navigator !== "undefined" &&
            typeof navigator.sendBeacon === "function"
          ? navigator.sendBeacon.bind(navigator)
          : null;
    if (sendBeacon) {
      const data =
        typeof Blob === "undefined"
          ? body
          : new Blob([body], { type: "application/json" });
      if (sendBeacon(url, data)) return;
    }
    const fetchTransport =
      fetchImpl !== undefined
        ? fetchImpl
        : typeof fetch === "function"
          ? fetch
          : null;
    if (fetchTransport) {
      void fetchTransport(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        credentials: "same-origin",
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // Reporting must never break the page.
  }
};

export type StartVitalsOptions = {
  win?: VitalsWindow;
  doc?: VitalsDocument;
  location?: { pathname: string };
  send?: (batch: VitalsBatch) => void;
  observe?: Observe;
};

/** Start collecting on this page view; returns a cleanup function. */
export const startVitals = ({
  win,
  doc,
  location,
  send = sendVitalsBatch,
  observe,
}: StartVitalsOptions = {}): (() => void) => {
  const browserWindow =
    win ??
    (typeof window === "undefined"
      ? undefined
      : (window as unknown as VitalsWindow));
  const browserDocument =
    doc ??
    (typeof document === "undefined"
      ? undefined
      : (document as unknown as VitalsDocument));
  const where = location ?? browserWindow?.location;
  const reporter = createVitalsReporter({
    send,
    screen: () => where?.pathname ?? "/",
    observe,
  });
  const onPageHide = () => reporter.flush();
  const onVisibility = () => {
    if (browserDocument?.visibilityState === "hidden") reporter.flush();
  };
  browserWindow?.addEventListener("pagehide", onPageHide);
  browserDocument?.addEventListener("visibilitychange", onVisibility);
  return () => {
    browserWindow?.removeEventListener("pagehide", onPageHide);
    browserDocument?.removeEventListener("visibilitychange", onVisibility);
    reporter.stop();
  };
};
