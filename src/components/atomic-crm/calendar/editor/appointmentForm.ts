import type { Recipient } from "../../mail/compose/composeApi";

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export type FormValues = {
  title: string;
  /** `YYYY-MM-DDTHH:mm`, the value of a datetime-local field (local time). */
  start: string;
  end: string;
  location: string;
  /** The invited people, one entry per address (chips of the participants field). */
  participants: Recipient[];
  /** The deal a new event is linked to, or null. */
  dealId: number | null;
};

/** UTC `2026-12-01T09:00:00Z` to a datetime-local value in the browser's zone. */
export function toLocalInput(utc: string): string {
  const d = new Date(utc);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A datetime-local value (browser zone) to UTC without milliseconds, or null. */
export function toUtc(local: string): string | null {
  const d = new Date(local);
  return Number.isNaN(d.getTime())
    ? null
    : d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** A catalogue key under `crm.calendar.editor.errors`, with its parameters. */
export type FormError = { key: string; params?: { address: string } };

export type Parsed =
  | {
      ok: true;
      value: {
        title: string;
        start: string;
        end: string;
        location: string | null;
        participants: { email: string; name?: string }[];
      };
    }
  | { ok: false; error: FormError };

/** Check the form and turn it into what the server takes. The error names the catalogue text to show. */
export function parseForm(values: FormValues): Parsed {
  const title = values.title.trim();
  if (title === "") return { ok: false, error: { key: "title_required" } };
  const start = toUtc(values.start);
  const end = toUtc(values.end);
  if (!start || !end) {
    return { ok: false, error: { key: "dates_required" } };
  }
  if (Date.parse(end) <= Date.parse(start)) {
    return { ok: false, error: { key: "end_after_start" } };
  }
  const bad = values.participants.find((p) => !EMAIL.test(p.email));
  if (bad)
    return {
      ok: false,
      error: { key: "invalid_address", params: { address: bad.email } },
    };
  return {
    ok: true,
    value: {
      title,
      start,
      end,
      location: values.location.trim() || null,
      participants: values.participants.map((p) =>
        p.name ? { email: p.email, name: p.name } : { email: p.email },
      ),
    },
  };
}
