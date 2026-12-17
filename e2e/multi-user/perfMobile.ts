import type { Page } from "@playwright/test";
import type { PerfMeasures } from "../../src/lib/perfBudget.ts";

interface VitalWindow extends Window {
  __lcpMs?: number;
  __inpMs?: number;
  __eventMaxMs?: number;
}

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
        if (w.__eventMaxMs === undefined || e.duration > w.__eventMaxMs) {
          w.__eventMaxMs = e.duration;
        }
        if (
          (e.interactionId ?? 0) > 0 &&
          (w.__inpMs === undefined || e.duration > w.__inpMs)
        ) {
          w.__inpMs = e.duration;
        }
      }
    }).observe({
      type: "event",
      // 16 is the minimum durationThreshold allowed by the PerformanceObserver API.
      durationThreshold: 16,
      buffered: true,
    } as PerformanceObserverInit);
  });
}

export async function readMobileMeasures(page: Page): Promise<PerfMeasures> {
  return page.evaluate(() => {
    const w = window as VitalWindow;
    return { lcpMs: w.__lcpMs, inpMs: w.__inpMs ?? w.__eventMaxMs };
  });
}

export async function waitForInteractionEntry(
  page: Page,
  timeoutMs = 5000,
): Promise<void> {
  try {
    await page.waitForFunction(
      () => {
        const w = window as VitalWindow;
        return w.__inpMs !== undefined || w.__eventMaxMs !== undefined;
      },
      undefined,
      { timeout: timeoutMs },
    );
  } catch {
    // Timeout is not a failure: the caller reports whatever was measured.
  }
}
