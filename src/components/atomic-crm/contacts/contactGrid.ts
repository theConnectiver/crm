import type { Contact, Ownership } from "../types";

// Columns and saved views of the contact grid (UX-ContactsGrid). Pure helpers:
// the column list, its sanitising, and the conversion between the list state
// and a saved view (`view_defs`, served by /api/meta/views).

export type ContactGridColumnKey =
  | "name"
  | "first_name"
  | "last_name"
  | "title"
  | "organization"
  | "owner"
  | "last_seen";

export interface ContactGridColumn {
  key: ContactGridColumnKey;
  /** Catalogue key of the header. */
  labelKey: string;
  /** Contact field an inline edit writes; absent for a read-only column. */
  editField?: "first_name" | "last_name" | "title";
}

export const GRID_COLUMNS: readonly ContactGridColumn[] = [
  { key: "name", labelKey: "crm.contact_records.column_name" },
  {
    key: "first_name",
    labelKey: "crm.contact_grid.columns.first_name",
    editField: "first_name",
  },
  {
    key: "last_name",
    labelKey: "crm.contact_grid.columns.last_name",
    editField: "last_name",
  },
  {
    key: "title",
    labelKey: "crm.contact_grid.columns.title",
    editField: "title",
  },
  { key: "organization", labelKey: "crm.ownership.organization" },
  { key: "owner", labelKey: "crm.contact_records.account_manager" },
  { key: "last_seen", labelKey: "resources.contacts.fields.last_seen" },
];

export const DEFAULT_GRID_COLUMNS: ContactGridColumnKey[] = [
  "name",
  "title",
  "organization",
  "owner",
  "last_seen",
];

/** True when a read-only cell has nothing to say (a card then leaves it out). */
export const isReadOnlyCellEmpty = (
  column: ContactGridColumn,
  contact: Contact,
) => {
  const ownership = contact as Contact & Ownership;
  switch (column.key) {
    case "organization":
      return !ownership.organization_name;
    case "owner":
      return !ownership.owner_email;
    case "last_seen":
      return !contact.last_seen;
    default:
      return false;
  }
};

export const GRID_COLUMNS_STORE_KEY = "crm.contacts.grid.columns";

const isColumnKey = (value: unknown): value is ContactGridColumnKey =>
  GRID_COLUMNS.some((column) => column.key === value);

/** Keeps the known keys once each, in order; "name" (the link to the record) always stays, first if missing. */
export function sanitizeColumns(value: unknown): ContactGridColumnKey[] {
  const list = Array.isArray(value) ? value : [];
  const kept = list.filter(
    (key, index): key is ContactGridColumnKey =>
      isColumnKey(key) && list.indexOf(key) === index,
  );
  return kept.includes("name") ? kept : ["name", ...kept];
}

/** Moves a column one place up (-1) or down (+1); returns the same order at the edges. */
export function moveColumn(
  columns: readonly ContactGridColumnKey[],
  key: ContactGridColumnKey,
  step: -1 | 1,
): ContactGridColumnKey[] {
  const from = columns.indexOf(key);
  const to = from + step;
  if (from < 0 || to < 0 || to >= columns.length) return [...columns];
  const next = [...columns];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Hides a visible column or shows a hidden one (at the end); "name" cannot be hidden. */
export function toggleColumn(
  columns: readonly ContactGridColumnKey[],
  key: ContactGridColumnKey,
): ContactGridColumnKey[] {
  if (key === "name") return [...columns];
  return columns.includes(key)
    ? columns.filter((column) => column !== key)
    : [...columns, key];
}

export interface ContactGridView {
  id: number;
  name: string;
  filters: Record<string, string>;
  sort: string | null;
  columns: string[] | null;
}

export interface GridState {
  filters: Record<string, unknown>;
  sort: { field: string; order: "ASC" | "DESC" };
  columns: ContactGridColumnKey[];
}

/** A saved view keeps text only: other filter values are stored as JSON. */
export function encodeFilters(
  filters: Record<string, unknown>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(filters)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => [
        key,
        typeof value === "string" ? value : JSON.stringify(value),
      ]),
  );
}

export function decodeFilters(
  filters: Record<string, string>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(filters).map(([key, value]) => {
      if (/^[[{]/.test(value) || /^-?\d+(\.\d+)?$/.test(value)) {
        try {
          return [key, JSON.parse(value)];
        } catch {
          return [key, value];
        }
      }
      return [key, value];
    }),
  );
}

export const encodeSort = (sort: GridState["sort"]): string =>
  `${sort.field}:${sort.order}`;

export function decodeSort(sort: string | null): GridState["sort"] | undefined {
  const match = /^([\w.]+):(ASC|DESC)$/.exec(sort ?? "");
  return match
    ? { field: match[1], order: match[2] as "ASC" | "DESC" }
    : undefined;
}

export function viewBody(name: string, state: GridState) {
  return {
    entity: "contacts",
    name: name.trim(),
    filters: encodeFilters(state.filters),
    sort: encodeSort(state.sort),
    columns: state.columns,
  };
}
