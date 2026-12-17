import { useEffect, useRef, useSyncExternalStore } from "react";

/**
 * The one keyboard-shortcut engine. Every global or per-screen shortcut is
 * registered here (`useShortcut`), so a single `keydown` listener applies the
 * same rules to all of them and the help dialog can list what is live.
 *
 * A combo is a list of steps: `["Mod", "k"]` is Ctrl/Cmd+K, `["g", "c"]` is the
 * sequence G then C, `["?"]` is a single key.
 */
export type ShortcutGroup = "global" | "navigation" | "screen";

export type ShortcutSpec = {
  id: string;
  group: ShortcutGroup;
  /** Catalogue key of the label shown in the help dialog. */
  labelKey: string;
  /** Alternative combos for the same action. */
  combos: readonly (readonly string[])[];
  handler: (event: KeyboardEvent) => void;
  /** Modifier combos only: still fire while typing in a field. Plain keys never do. */
  allowInEditable?: boolean;
  /** Still fires while a dialog is open. */
  allowInDialog?: boolean;
  /** Not registered (and not listed) while false. */
  enabled?: boolean;
};

/** A sequence is abandoned when the next key does not come within this delay. */
export const SEQUENCE_TIMEOUT_MS = 1000;

type Entry = ShortcutSpec & { token: symbol };

const entries = new Set<Entry>();
const listeners = new Set<() => void>();
let snapshot: readonly Entry[] = [];
let pending: { steps: string[]; timer: ReturnType<typeof setTimeout> } | null =
  null;

let singleKeyEnabled = true;

/**
 * WCAG 2.1.4: single-character shortcuts can be turned off. Modifier combos
 * (Ctrl/Cmd+K, Ctrl/Cmd+B) are not affected.
 */
export const setSingleKeyShortcutsEnabled = (enabled: boolean) => {
  singleKeyEnabled = enabled;
  if (!enabled) clearPending();
  publish();
};

const MODIFIER_KEYS = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "AltGraph",
  "CapsLock",
]);

const isEditableTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.closest(
      "input, textarea, select, [contenteditable='true'], [role='textbox']",
    ) !== null);

const hasOpenDialog = (): boolean =>
  document.querySelector("[role='dialog'], [role='alertdialog']") !== null;

const isLetter = (step: string) => /^[a-z]$/.test(step);

const matchesStep = (event: KeyboardEvent, step: string, mod: boolean) => {
  if (mod) {
    return (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      (event.key.toLowerCase() === step ||
        (isLetter(step) && event.code === `Key${step.toUpperCase()}`))
    );
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  // A letter with Shift is another key; symbols such as ? and / carry Shift themselves.
  if (isLetter(step))
    return !event.shiftKey && event.key.toLowerCase() === step;
  return event.key === step;
};

const clearPending = () => {
  if (pending) clearTimeout(pending.timer);
  pending = null;
};

const onKeyDown = (event: KeyboardEvent) => {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.repeat ||
    MODIFIER_KEYS.has(event.key)
  )
    return;
  const editable = isEditableTarget(event.target);
  const dialog = hasOpenDialog();
  // Plain keys never fire in a field; modifier combos only when the shortcut allows it.
  const combos = snapshot
    .filter((entry) => !dialog || entry.allowInDialog)
    .flatMap((entry) => entry.combos.map((combo) => ({ entry, combo })))
    .filter(({ combo }) => singleKeyEnabled || combo[0] === "Mod")
    .filter(
      ({ entry, combo }) =>
        !editable || (combo[0] === "Mod" && entry.allowInEditable),
    );

  if (pending) {
    const steps = [...pending.steps];
    clearPending();
    const index = steps.length;
    const next = combos.filter(
      ({ combo }) =>
        combo.length > index &&
        steps.every((step, i) => combo[i] === step) &&
        matchesStep(event, combo[index], false),
    );
    const done = next.find(({ combo }) => combo.length === index + 1);
    if (done) {
      event.preventDefault();
      done.entry.handler(event);
      return;
    }
    if (next.length > 0) {
      pending = {
        steps: [...steps, event.key.toLowerCase()],
        timer: setTimeout(clearPending, SEQUENCE_TIMEOUT_MS),
      };
      return;
    }
  }

  const hit = combos.find(({ combo }) =>
    combo[0] === "Mod"
      ? matchesStep(event, combo[1], true)
      : combo.length === 1 && matchesStep(event, combo[0], false),
  );
  if (hit) {
    event.preventDefault();
    hit.entry.handler(event);
    return;
  }

  const starts = combos.some(
    ({ combo }) =>
      combo[0] !== "Mod" &&
      combo.length > 1 &&
      matchesStep(event, combo[0], false),
  );
  if (starts) {
    pending = {
      steps: [event.key.toLowerCase()],
      timer: setTimeout(clearPending, SEQUENCE_TIMEOUT_MS),
    };
  }
};

const publish = () => {
  snapshot = [...entries];
  listeners.forEach((listener) => listener());
};

const register = (specs: readonly ShortcutSpec[]): (() => void) => {
  const added = specs.map((spec) => ({ ...spec, token: Symbol(spec.id) }));
  if (entries.size === 0 && added.length > 0) {
    window.addEventListener("keydown", onKeyDown);
  }
  added.forEach((entry) => entries.add(entry));
  publish();
  return () => {
    added.forEach((entry) => entries.delete(entry));
    if (entries.size === 0) {
      window.removeEventListener("keydown", onKeyDown);
      clearPending();
    }
    publish();
  };
};

/** Registers shortcuts for the lifetime of the calling component. */
export const useShortcuts = (specs: readonly ShortcutSpec[]) => {
  const latest = useRef(specs);
  useEffect(() => {
    latest.current = specs;
  });
  const active = specs.filter((spec) => spec.enabled !== false);
  const signature = JSON.stringify(
    active.map(({ handler: _handler, ...rest }) => rest),
  );
  useEffect(() => {
    const live = (JSON.parse(signature) as Omit<ShortcutSpec, "handler">[]).map(
      (rest) => ({
        ...rest,
        handler: (event: KeyboardEvent) =>
          latest.current.find((spec) => spec.id === rest.id)?.handler(event),
      }),
    );
    return register(live);
  }, [signature]);
};

export const useShortcut = (spec: ShortcutSpec) => useShortcuts([spec]);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The shortcuts currently registered, for the help dialog. */
export const useRegisteredShortcuts = (): readonly Omit<
  ShortcutSpec,
  "handler"
>[] =>
  useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => snapshot,
  );
