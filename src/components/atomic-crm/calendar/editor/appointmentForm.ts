const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export type FormValues = {
  title: string;
  /** `YYYY-MM-DDTHH:mm`, the value of a datetime-local field (local time). */
  start: string;
  end: string;
  location: string;
  /** One address per line, or separated by commas or semicolons. */
  participants: string;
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

export const splitAddresses = (text: string): string[] =>
  text.split(/[\s,;]+/).filter((s) => s !== "");

export type Parsed =
  | {
      ok: true;
      value: {
        title: string;
        start: string;
        end: string;
        location: string | null;
        participants: { email: string }[];
      };
    }
  | { ok: false; error: string };

/** Check the form and turn it into what the server takes. Messages are shown as they are. */
export function parseForm(values: FormValues): Parsed {
  const title = values.title.trim();
  if (title === "") return { ok: false, error: "Indiquez un titre." };
  const start = toUtc(values.start);
  const end = toUtc(values.end);
  if (!start || !end) {
    return { ok: false, error: "Indiquez le début et la fin." };
  }
  if (Date.parse(end) <= Date.parse(start)) {
    return { ok: false, error: "La fin doit être après le début." };
  }
  const addresses = splitAddresses(values.participants);
  const bad = addresses.find((a) => !EMAIL.test(a));
  if (bad) return { ok: false, error: `Adresse invalide : ${bad}` };
  return {
    ok: true,
    value: {
      title,
      start,
      end,
      location: values.location.trim() || null,
      participants: addresses.map((email) => ({ email })),
    },
  };
}
