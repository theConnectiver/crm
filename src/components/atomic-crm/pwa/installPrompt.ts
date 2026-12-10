import { useCallback, useSyncExternalStore } from "react";

/** The non-standard event Chromium fires when the app can be installed. */
type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type State = { event: InstallEvent | null; installed: boolean };

let state: State = { event: null, installed: false };
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  listeners.forEach((listener) => listener());
};

export const isStandalone = (): boolean =>
  window.matchMedia?.("(display-mode: standalone)").matches === true ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** iPhone, iPad (also the desktop-class iPadOS UA): no install event, a manual gesture instead. */
export const isIos = (): boolean =>
  !/CriOS|FxiOS/.test(navigator.userAgent) &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

let started = false;
/** Called once at app start: the event fires early and only once, so it must be caught before React mounts. */
export const captureInstallPrompt = (): void => {
  if (started) return;
  started = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    set({ ...state, event: event as InstallEvent });
  });
  window.addEventListener("appinstalled", () =>
    set({ event: null, installed: true }),
  );
};

/** Test helper: forget the captured event and the installed flag. */
export const resetInstallState = (): void =>
  set({ event: null, installed: false });

export type InstallMode = "prompt" | "ios" | "hidden";

export const useInstallApp = () => {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => state,
  );
  const mode: InstallMode =
    current.installed || isStandalone()
      ? "hidden"
      : current.event
        ? "prompt"
        : isIos()
          ? "ios"
          : "hidden";
  /** Runs the browser prompt; on "ios" the caller opens its own sheet. */
  const install = useCallback(async () => {
    const event = state.event;
    if (!event) return;
    await event.prompt();
    const { outcome } = await event.userChoice;
    // The event can be used once; the entry returns only if a new one arrives.
    set({ event: null, installed: outcome === "accepted" });
  }, []);
  return { mode, install };
};
