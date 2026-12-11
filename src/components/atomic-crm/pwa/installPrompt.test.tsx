import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import {
  captureInstallPrompt,
  resetInstallState,
  useInstallApp,
} from "./installPrompt";

const Probe = () => {
  const { mode, install } = useInstallApp();
  return (
    <button type="button" onClick={() => void install()}>
      mode:{mode}
    </button>
  );
};

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1";
const originalUa = navigator.userAgent;
const setUserAgent = (ua: string) =>
  Object.defineProperty(navigator, "userAgent", {
    value: ua,
    configurable: true,
  });

const fireInstallEvent = (outcome: "accepted" | "dismissed" = "accepted") => {
  const prompt = vi.fn().mockResolvedValue(undefined);
  const event = Object.assign(new Event("beforeinstallprompt"), {
    prompt,
    userChoice: Promise.resolve({ outcome }),
  });
  window.dispatchEvent(event);
  return prompt;
};

describe("useInstallApp", () => {
  captureInstallPrompt();
  afterEach(() => {
    vi.restoreAllMocks();
    setUserAgent(originalUa);
    resetInstallState();
  });

  it("hides the entry on a browser that supports neither", async () => {
    const screen = await render(<Probe />);
    await expect.element(screen.getByText("mode:hidden")).toBeVisible();
  });

  it("offers the install once the browser fires beforeinstallprompt, and prompts on click", async () => {
    const screen = await render(<Probe />);
    const prompt = fireInstallEvent();
    await expect.element(screen.getByText("mode:prompt")).toBeVisible();

    await screen.getByText("mode:prompt").click();

    await expect.element(screen.getByText("mode:hidden")).toBeVisible();
    expect(prompt).toHaveBeenCalledOnce();
  });

  it("hides the entry once the app is installed", async () => {
    const screen = await render(<Probe />);
    fireInstallEvent();
    await expect.element(screen.getByText("mode:prompt")).toBeVisible();
    window.dispatchEvent(new Event("appinstalled"));
    await expect.element(screen.getByText("mode:hidden")).toBeVisible();
  });

  it("hides the entry when the app already runs standalone", async () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
    } as MediaQueryList);
    const screen = await render(<Probe />);
    fireInstallEvent();
    await expect.element(screen.getByText("mode:hidden")).toBeVisible();
  });

  it("falls back to the manual how-to on iOS Safari", async () => {
    setUserAgent(IPHONE_UA);
    const screen = await render(<Probe />);
    await expect.element(screen.getByText("mode:ios")).toBeVisible();
  });
});
