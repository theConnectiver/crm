/**
 * Dashboard agenda row: a calendar event or a task, already keyed for lists.
 * `time` is local "HH:mm", or null for all-day events and untimed tasks.
 */
export type AgendaItem = {
  key: string;
  kind: "event" | "task";
  title: string;
  time: string | null;
  sortMs: number;
  contactId: number | string | null;
  location: string | null;
};

/** Contact fields needed to place a call or fall back to a company address. */
export type AgendaContact = {
  id: number | string;
  first_name: string;
  last_name: string;
  company_id?: number | string | null;
  phone_jsonb?: { number: string; type: string }[];
};

/** Company fields used to build a postal address for directions. */
export type AgendaCompany = {
  id: number | string;
  name: string;
  address?: string;
  city?: string;
  zipcode?: string;
  country?: string;
};

/** Google Maps directions URL for a free-form destination string. */
export const directionsUrl = (address: string): string =>
  "https://www.google.com/maps/dir/?api=1&destination=" +
  encodeURIComponent(address);

const trimmed = (value: string | undefined): string => (value ?? "").trim();

/**
 * Postal line from a company, or null when street, city, and zip are all empty.
 * Country alone is not treated as an address.
 */
export const companyAddress = (c: AgendaCompany | undefined): string | null => {
  if (!c) return null;
  const street = trimmed(c.address);
  const city = trimmed(c.city);
  const zip = trimmed(c.zipcode);
  const country = trimmed(c.country);
  if (!street && !city && !zip) return null;
  const locality = [zip, city].filter(Boolean).join(" ");
  return [street, locality, country].filter(Boolean).join(", ");
};

/** The item's own location when set, otherwise the linked company's address. */
export const resolveAddress = (
  item: AgendaItem,
  company?: AgendaCompany,
): string | null => {
  const location = item.location?.trim() ?? "";
  return location || companyAddress(company);
};

/** First stored phone number with a non-empty trimmed value, or null. */
export const firstPhone = (contact?: AgendaContact): string | null => {
  for (const entry of contact?.phone_jsonb ?? []) {
    const number = entry.number?.trim() ?? "";
    if (number) return number;
  }
  return null;
};

const EXTENSION_PATTERN = /\s*(?:ext\.?|poste|x)\s*(\d+)\s*$/i;

/**
 * `tel:` URI keeping digits and a single leading plus. A trailing extension
 * (x, ext, poste) becomes `;ext=`. Null when the number holds no digit.
 */
export const telUrl = (phone: string): string | null => {
  const extension = EXTENSION_PATTERN.exec(phone);
  const base = extension ? phone.slice(0, extension.index) : phone;
  const digits = base.replace(/\D/g, "");
  if (!digits) return null;
  const leadingPlus = base.trimStart().startsWith("+");
  return (
    "tel:" +
    (leadingPlus ? "+" : "") +
    digits +
    (extension ? ";ext=" + extension[1] : "")
  );
};

/** Copy sorted by `sortMs` ascending. Stable; does not mutate the input. */
export const sortAgenda = (items: AgendaItem[]): AgendaItem[] =>
  [...items].sort((a, b) => a.sortMs - b.sortMs);
