/** Widgets of the start page grid, in their default order. */
export const WIDGET_IDS = [
  "tasks",
  "agenda",
  "mail",
  "pipeline",
  "activity",
] as const;

export type WidgetId = (typeof WIDGET_IDS)[number];
/** S = one column, M = two columns, L = the whole row. */
export type WidgetSize = "S" | "M" | "L";
export const SIZES: readonly WidgetSize[] = ["S", "M", "L"];

export type DashboardLayout = {
  order: WidgetId[];
  sizes: Record<WidgetId, WidgetSize>;
};

export const DEFAULT_LAYOUT: DashboardLayout = {
  order: [...WIDGET_IDS],
  sizes: { tasks: "M", agenda: "S", mail: "S", pipeline: "M", activity: "S" },
};

const isSize = (value: unknown): value is WidgetSize =>
  value === "S" || value === "M" || value === "L";

/** The saved text back to a layout; anything unreadable gives the default. Unknown widgets are dropped, new ones appended. */
export const parseLayout = (raw: string | null): DashboardLayout => {
  if (!raw) return DEFAULT_LAYOUT;
  try {
    const saved = JSON.parse(raw) as {
      order?: unknown;
      sizes?: Record<string, unknown>;
    };
    const known = (Array.isArray(saved.order) ? saved.order : []).filter(
      (id, index, all): id is WidgetId =>
        WIDGET_IDS.includes(id as WidgetId) && all.indexOf(id) === index,
    );
    const order = [...known, ...WIDGET_IDS.filter((id) => !known.includes(id))];
    const sizes = Object.fromEntries(
      WIDGET_IDS.map((id) => [
        id,
        isSize(saved.sizes?.[id]) ? saved.sizes[id] : DEFAULT_LAYOUT.sizes[id],
      ]),
    ) as Record<WidgetId, WidgetSize>;
    return { order, sizes };
  } catch {
    return DEFAULT_LAYOUT;
  }
};

export const setWidgetSize = (
  layout: DashboardLayout,
  id: WidgetId,
  size: WidgetSize,
): DashboardLayout => ({ ...layout, sizes: { ...layout.sizes, [id]: size } });

/** Puts `id` where `target` is now. */
export const moveWidget = (
  layout: DashboardLayout,
  id: WidgetId,
  target: WidgetId,
): DashboardLayout => {
  if (id === target) return layout;
  const without = layout.order.filter((entry) => entry !== id);
  const at = layout.order.indexOf(target);
  return {
    ...layout,
    order: [...without.slice(0, at), id, ...without.slice(at)],
  };
};

/** The size a drag of the corner ends on, from the width the card was dragged to. */
export const sizeFromWidth = (
  width: number,
  columnWidth: number,
  gap: number,
): WidgetSize => {
  const columns = Math.round((width + gap) / (columnWidth + gap));
  return columns <= 1 ? "S" : columns === 2 ? "M" : "L";
};

export const layoutStorageKey = (userId: string | number | undefined) =>
  `cosmo:home-layout:v1:${userId ?? "anonymous"}`;
