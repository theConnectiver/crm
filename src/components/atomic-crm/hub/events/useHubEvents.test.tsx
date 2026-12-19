import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { hubTimelineKey } from "../hubKeys";
import {
  BACKOFF_START_MS,
  HUB_CONVERSATIONS_KEY,
  APPROVALS_KEY,
  HUB_EVENTS_URL,
  POLL_MS,
  STABLE_OPEN_MS,
  openHubEvents,
  useHubEvents,
} from "./useHubEvents";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, ((event: MessageEvent) => void)[]>();
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: string) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(new MessageEvent(type, { data }));
    }
  }
}

const mailChanged = (contactIds: number[], extra: object = {}) =>
  JSON.stringify({
    type: "mail.changed",
    contactIds,
    unknown: false,
    ...extra,
  });

/** An active query: its fetch count is what the hub screen would refetch. */
const watch = (client: QueryClient, queryKey: readonly unknown[]) => {
  const queryFn = vi.fn(async () => "rows");
  new QueryObserver(client, {
    queryKey,
    queryFn,
    staleTime: Infinity,
  }).subscribe(() => {});
  return queryFn;
};

const settle = () => vi.advanceTimersByTimeAsync(0);
const latest = () => FakeEventSource.instances.at(-1)!;

describe("approval.changed", () => {
  it("refetches the approval queries, the badge and the page alike", async () => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    const client = new QueryClient();
    const badge = watch(client, [...APPROVALS_KEY, "list", "pending"]);
    const page = watch(client, [...APPROVALS_KEY, "list", "all"]);
    const other = watch(client, ["tasks", "getList"]);
    await settle();
    const stop = openHubEvents(client);
    latest().onopen?.();

    latest().emit("approval.changed", "{}");
    await settle();

    expect(badge).toHaveBeenCalledTimes(2);
    expect(page).toHaveBeenCalledTimes(2);
    expect(other).toHaveBeenCalledTimes(1);
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

describe("openHubEvents", () => {
  let client: QueryClient;
  let timeline7: ReturnType<typeof watch>;
  let timeline8: ReturnType<typeof watch>;
  let conversations: ReturnType<typeof watch>;

  beforeEach(async () => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    client = new QueryClient();
    timeline7 = watch(client, [...hubTimelineKey(7), "mail"]);
    timeline8 = watch(client, [...hubTimelineKey(8), "mail"]);
    conversations = watch(client, [...HUB_CONVERSATIONS_KEY, "all"]);
    await settle();
  });

  afterEach(() => {
    client.clear();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("opens the event stream once, on the same-origin address", () => {
    const stop = openHubEvents(client);

    expect(FakeEventSource.instances.map((s) => s.url)).toEqual([
      HUB_EVENTS_URL,
    ]);
    stop();
  });

  it("refetches the timeline of the received contacts and the conversations, not other timelines", async () => {
    const stop = openHubEvents(client);
    latest().onopen?.();

    latest().emit("mail.changed", mailChanged([7]));
    await settle();

    expect(timeline7).toHaveBeenCalledTimes(2);
    expect(conversations).toHaveBeenCalledTimes(2);
    expect(timeline8).toHaveBeenCalledTimes(1);
    stop();
  });

  it("refetches every timeline when the event names no contact", async () => {
    const stop = openHubEvents(client);
    latest().onopen?.();

    latest().emit("mail.changed", mailChanged([], { unknown: true }));
    await settle();

    expect(timeline7).toHaveBeenCalledTimes(2);
    expect(timeline8).toHaveBeenCalledTimes(2);
    expect(conversations).toHaveBeenCalledTimes(2);
    stop();
  });

  it.each(["not json", "null", "{}", '{"contactIds":["7"]}'])(
    "ignores the malformed payload %s",
    async (payload) => {
      const stop = openHubEvents(client);
      latest().onopen?.();

      latest().emit("mail.changed", payload);
      await settle();

      expect(timeline7).toHaveBeenCalledTimes(1);
      expect(conversations).toHaveBeenCalledTimes(1);
      stop();
    },
  );

  it("polls every 15 s while the stream is not open and stops once it opens", async () => {
    const stop = openHubEvents(client);

    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(timeline7).toHaveBeenCalledTimes(2);

    latest().onopen?.();
    await vi.advanceTimersByTimeAsync(POLL_MS * 4);
    expect(timeline7).toHaveBeenCalledTimes(2);
    stop();
  });

  it("polls within 20 s when the browser has no EventSource", async () => {
    vi.stubGlobal("EventSource", undefined);
    const stop = openHubEvents(client);

    await vi.advanceTimersByTimeAsync(20_000);

    expect(POLL_MS).toBeLessThan(20_000);
    expect(timeline7).toHaveBeenCalledTimes(2);
    expect(conversations).toHaveBeenCalledTimes(2);
    expect(FakeEventSource.instances).toHaveLength(0);
    stop();
  });

  it("reconnects with a doubling delay, catches up once on reopen and resets the delay", async () => {
    const stop = openHubEvents(client);
    latest().onopen?.();

    latest().onerror?.();
    expect(FakeEventSource.instances[0].closed).toBe(true);
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS - 1);
    expect(FakeEventSource.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeEventSource.instances).toHaveLength(2);

    latest().onerror?.();
    await vi.advanceTimersByTimeAsync(2 * BACKOFF_START_MS - 1);
    expect(FakeEventSource.instances).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeEventSource.instances).toHaveLength(3);

    const before = timeline7.mock.calls.length;
    latest().onopen?.();
    await settle();
    expect(timeline7).toHaveBeenCalledTimes(before + 1);

    // The delay only resets once the stream stays open for STABLE_OPEN_MS.
    await vi.advanceTimersByTimeAsync(STABLE_OPEN_MS);
    latest().onerror?.();
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS);
    expect(FakeEventSource.instances).toHaveLength(4);
    stop();
  });

  it("keeps doubling the reconnect delay when the stream drops before it is stable", async () => {
    const stop = openHubEvents(client);
    latest().onerror?.();
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS);
    expect(FakeEventSource.instances).toHaveLength(2);

    latest().onopen?.();
    await vi.advanceTimersByTimeAsync(STABLE_OPEN_MS - 1);
    latest().onerror?.();

    await vi.advanceTimersByTimeAsync(2 * BACKOFF_START_MS - 1);
    expect(FakeEventSource.instances).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeEventSource.instances).toHaveLength(3);
    stop();
  });

  it("resets the reconnect delay to 1 s once the stream stayed open for the stable period", async () => {
    const stop = openHubEvents(client);
    latest().onerror?.();
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS);
    latest().onerror?.();
    await vi.advanceTimersByTimeAsync(2 * BACKOFF_START_MS);
    expect(FakeEventSource.instances).toHaveLength(3);

    latest().onopen?.();
    await vi.advanceTimersByTimeAsync(STABLE_OPEN_MS);
    latest().onerror?.();

    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS);
    expect(FakeEventSource.instances).toHaveLength(4);
    stop();
  });

  it("polls while the stream is down", async () => {
    const stop = openHubEvents(client);
    latest().onopen?.();
    latest().onerror?.();

    await vi.advanceTimersByTimeAsync(POLL_MS);

    expect(timeline7.mock.calls.length).toBeGreaterThanOrEqual(2);
    stop();
  });

  it("closes the stream and cancels every timer when stopped", async () => {
    const stop = openHubEvents(client);
    latest().onopen?.();
    latest().onerror?.();

    stop();
    await vi.advanceTimersByTimeAsync(BACKOFF_START_MS * 100);

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(timeline7).toHaveBeenCalledTimes(1);
  });
});

describe("useHubEvents", () => {
  const Probe = () => {
    useHubEvents();
    return null;
  };
  const wrap = (children: React.ReactNode, client: QueryClient) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  beforeEach(() => {
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shares one stream between callers and closes it when the last one unmounts", async () => {
    const client = new QueryClient();
    const first = await render(wrap(<Probe />, client));
    const second = await render(wrap(<Probe />, client));

    expect(FakeEventSource.instances).toHaveLength(1);

    await first.unmount();
    expect(FakeEventSource.instances[0].closed).toBe(false);
    await second.unmount();
    expect(FakeEventSource.instances[0].closed).toBe(true);
  });
});
