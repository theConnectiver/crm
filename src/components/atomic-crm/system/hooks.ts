import { useTranslate } from "ra-core";
import { useCallback, useEffect, useState } from "react";

/** `t("key", "English default")` reads `crm.system.key`. */
export const useSystemText = () => {
  const translate = useTranslate();
  return useCallback(
    (key: string, fallback: string, options: Record<string, unknown> = {}) =>
      translate(`crm.system.${key}`, { _: fallback, ...options }),
    [translate],
  );
};

const WORDS = {
  level: ["error", "warn", "info", "debug", "trace"],
  result: ["pass", "fail"],
  disposition: ["none", "quarantine", "reject"],
} as const;

/** Turns a value sent by the mail server (a level, a verdict) into a word of the screen's language; an unknown value stays as it came. */
export const useServerWord = () => {
  const t = useSystemText();
  return useCallback(
    (group: keyof typeof WORDS, value: string) =>
      (WORDS[group] as readonly string[]).includes(value)
        ? t(`words.${group}.${value}`, value)
        : value,
    [t],
  );
};

export type Loaded<T> = {
  data?: T;
  error?: unknown;
  pending: boolean;
  reload: () => void;
};

/** Runs `load` on mount and again when it changes or `reload` is called. */
export function useLoad<T>(load: () => Promise<T>): Loaded<T> {
  const [state, setState] = useState<{
    data?: T;
    error?: unknown;
    pending: boolean;
  }>({ pending: true });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && setState({ data, pending: false }),
      (error) => live && setState({ error, pending: false }),
    );
    return () => {
      live = false;
    };
  }, [load, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { ...state, reload };
}

/** HTTP status of a failed call, when it has one. */
export const statusOf = (error: unknown): number | undefined =>
  typeof error === "object" && error !== null && "status" in error
    ? Number((error as { status: unknown }).status)
    : undefined;

/** A French sentence for a failed call: never the raw server text. */
export const useFailureText = () => {
  const t = useSystemText();
  return (error: unknown) =>
    [502, 503, 504].includes(statusOf(error) ?? 0)
      ? t(
          "failure.unavailable",
          "The mail server does not answer. Try again in a moment.",
        )
      : t("failure.generic", "The request failed. Try again.");
};

const day = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" });
const dayTime = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "short",
  timeStyle: "medium",
});
const safe = (format: Intl.DateTimeFormat, iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : format.format(date);
};
export const formatDay = (iso: string) => safe(day, iso);
export const formatDayTime = (iso: string) => safe(dayTime, iso);

const number = new Intl.NumberFormat("fr-FR");
/** A number the way the screen writes it: `6,5`, `1 440`. */
export const formatNumber = (value: number) => number.format(value);
