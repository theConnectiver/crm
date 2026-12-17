import type { Page } from "@playwright/test";
import type { PerfMeasures } from "../../src/lib/perfBudget.ts";

interface VitalWindow extends Window {
  __lcpMs?: number;
  __inpMs?: number;
}

// Event timing fields that the DOM lib typings do not declare yet.
type InteractionEntry = PerformanceEntry & { interactionId?: number };

export async function applyMobileThrottling(page: Page): Promise<void> {
  const client = await page.context().newCDPSession(page);
  await client.send("Network.enable");
  await client.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: 201600,
    uploadThroughput: 84375,
  });
  await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
}

export async function installVitalsCollector(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as VitalWindow;
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) w.__lcpMs = last.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const e = entry as InteractionEntry;
        if (
          (e.interactionId ?? 0) > 0 &&
          (w.__inpMs === undefined || e.duration > w.__inpMs)
        ) {
          w.__inpMs = e.duration;
        }
      }
    }).observe({
      type: "event",
      durationThreshold: 16,
      buffered: true,
    } as PerformanceObserverInit);
  });
}

export async function readMobileMeasures(page: Page): Promise<PerfMeasures> {
  return page.evaluate(() => {
    const w = window as VitalWindow;
    return { lcpMs: w.__lcpMs ?? 0, inpMs: w.__inpMs ?? 0 };
  });
}
