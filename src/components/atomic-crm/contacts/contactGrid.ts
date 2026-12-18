import {
  isPresetMarkerKey,
  presetMarkerKey,
  resolveLastSeen,
  tokenizeLastSeen,
} from "./lastSeenPresets";
import type { DraggableProvidedDraggableProps } from "@hello-pangea/dnd";
import type { CSSProperties } from "react";
import type { Contact, Ownership } from "../types";

// Columns and saved views of the contact grid (UX-ContactsGrid). Pure helpers:
// the column list, its sanitising, and the conversion between the list state
// and a saved view (`view_defs`, served by /api/meta/views).

export type ContactGridColumnKey =
  | "name"
  | "first_name"
  | "last_name"
  | "title"
  | "company"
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
  { key: "company", labelKey: "crm.contact_grid.columns.company" },
  { key: "organization", labelKey: "crm.ownership.organization" },
  { key: "owner", labelKey: "crm.contact_records.account_manager" },
  { key: "last_seen", labelKey: "resources.contacts.fields.last_seen" },
];

export const DEFAULT_GRID_COLUMNS: ContactGridColumnKey[] = [
  "name",
  "title",
  "company",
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
    case "company":
      return contact.company_id == null || !contact.company_name;
    case "owner":
      // A masked owner (id set, e-mail hidden) is still an owner.
      return !ownership.owner_email && ownership.owner_id == null;
    case "last_seen":
      return !contact.last_seen;
    default:
      return false;
  }
};

export const GRID_COLUMNS_STORE_KEY = "crm.contacts.grid.columns";
export const GRID_WIDTHS_STORE_KEY = "crm.contacts.grid.widths";
/** Store key prefix of the density: the hook stores it as `<key>.density`. */
export const GRID_STORE_KEY = "crm.contacts.grid";

/** Width in px of the selection column (a 44 px touch target). */
export const SELECT_COLUMN_WIDTH = 44;
export const MIN_COLUMN_WIDTH = 96;
export const MAX_COLUMN_WIDTH = 640;

export const DEFAULT_COLUMN_WIDTHS: Record<ContactGridColumnKey, number> = {
  name: 280,
  first_name: 140,
  last_name: 140,
  title: 180,
  company: 180,
  organization: 180,
  owner: 180,
  last_seen: 160,
};

/** The list sort field a header click asks for (the server sorts; the name column sorts by last name). */
export const GRID_SORT_FIELDS: Record<ContactGridColumnKey, string> = {
  name: "last_name",
  first_name: "first_name",
  last_name: "last_name",
  title: "title",
  company: "company_name",
  organization: "organization_name",
  owner: "owner_email",
  last_seen: "last_seen",
};

export const clampWidth = (width: number): number =>
  Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)));

/** One width per column: a stored number is kept within bounds, anything else falls back to the default. */
export function sanitizeWidths(
  value: unknown,
): Record<ContactGridColumnKey, number> {
  const stored =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  return Object.fromEntries(
    GRID_COLUMNS.map(({ key }) => {
      const width = stored[key];
      return [
        key,
        typeof width === "number" && Number.isFinite(width)
          ? clampWidth(width)
          : DEFAULT_COLUMN_WIDTHS[key],
      ];
    }),
  ) as Record<ContactGridColumnKey, number>;
}

/** Exact width of the table: the selection column plus the shown columns. */
export const gridTableWidth = (
  columns: readonly ContactGridColumnKey[],
  widths: Record<ContactGridColumnKey, number>,
): number =>
  columns.reduce((sum, key) => sum + widths[key], SELECT_COLUMN_WIDTH);

/**
 * The drag library moves a dragged item freely; a column header only slides
 * along the row (axis "x") and a chooser row along the list (axis "y").
 */
export function lockAxis(
  style: DraggableProvidedDraggableProps["style"],
  axis: "x" | "y",
): CSSProperties | undefined {
  const match = /^translate\((-?[\d.]+)px, (-?[\d.]+)px\)$/.exec(
    style?.transform ?? "",
  );
  if (!style || !match) return style;
  const [, x, y] = match;
  return {
    ...style,
    transform:
      axis === "x" ? `translate(${x}px, 0px)` : `translate(0px, ${y}px)`,
  };
}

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

/** Moves the column at index `from` to index `to`; returns the same order when the move goes nowhere. */
export function reorderColumns(
  columns: readonly ContactGridColumnKey[],
  from: number,
  to: number,
): ContactGridColumnKey[] {
  const outside = (index: number) => index < 0 || index >= columns.length;
  if (from === to || outside(from) || outside(to)) return [...columns];
  const next = [...columns];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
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
  now = new Date(),
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(filters)
      .filter(
        ([key, value]) =>
          value !== undefined && value !== null && !isPresetMarkerKey(key),
      )
      .map(([key, raw]) => {
        const value = tokenizeLastSeen(
          key,
          raw,
          filters[presetMarkerKey(key)],
          now,
        );
        return [key, typeof value === "string" ? value : JSON.stringify(value)];
      }),
  );
}

/** Filters whose value is a number: a saved view stores them as text and recall restores the number the toggles compare with. */
const NUMERIC_FILTER_KEYS = new Set([
  "owner_id",
  "owner_id@eq",
  "organization_id",
  "nb_tasks@gt",
  "is_draft",
]);

export function decodeFilters(
  filters: Record<string, string>,
  now = new Date(),
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(filters).flatMap(([key, value]) => {
      const resolved = resolveLastSeen(key, value, now);
      if (resolved !== value) {
        return [
          [key, resolved],
          [presetMarkerKey(key), value],
        ];
      }
      if (NUMERIC_FILTER_KEYS.has(key) && /^-?\d+(\.\d+)?$/.test(value)) {
        return [[key, Number(value)]];
      }
      if (/^[[{]/.test(value)) {
        try {
          return [[key, JSON.parse(value)]];
        } catch {
          return [[key, value]];
        }
      }
      return [[key, value]];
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
