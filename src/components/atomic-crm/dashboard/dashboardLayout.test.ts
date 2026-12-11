import { describe, expect, it } from "vitest";

import {
  DEFAULT_LAYOUT,
  layoutStorageKey,
  moveWidget,
  parseLayout,
  setWidgetSize,
  sizeFromWidth,
} from "./dashboardLayout";

describe("dashboard layout", () => {
  it("gives the default layout when nothing or garbage is saved", () => {
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout("{not json")).toEqual(DEFAULT_LAYOUT);
  });

  it("restores a saved size and order, drops unknown widgets and appends new ones", () => {
    const saved = JSON.stringify({
      order: ["activity", "ghost", "tasks"],
      sizes: { tasks: "L", activity: "bogus" },
    });
    const layout = parseLayout(saved);
    expect(layout.order).toEqual([
      "activity",
      "tasks",
      "agenda",
      "mail",
      "pipeline",
    ]);
    expect(layout.sizes.tasks).toBe("L");
    expect(layout.sizes.activity).toBe(DEFAULT_LAYOUT.sizes.activity);
  });

  it("changes one widget size without touching the others", () => {
    const next = setWidgetSize(DEFAULT_LAYOUT, "mail", "L");
    expect(next.sizes.mail).toBe("L");
    expect(next.sizes.tasks).toBe(DEFAULT_LAYOUT.sizes.tasks);
    expect(DEFAULT_LAYOUT.sizes.mail).toBe("S");
  });

  it("moves a widget to the place of another", () => {
    expect(moveWidget(DEFAULT_LAYOUT, "activity", "tasks").order).toEqual([
      "activity",
      "tasks",
      "agenda",
      "mail",
      "pipeline",
    ]);
    expect(moveWidget(DEFAULT_LAYOUT, "tasks", "activity").order).toEqual([
      "agenda",
      "mail",
      "pipeline",
      "activity",
      "tasks",
    ]);
  });

  it("snaps a dragged width to S, M or L", () => {
    expect(sizeFromWidth(300, 300, 24)).toBe("S");
    expect(sizeFromWidth(640, 300, 24)).toBe("M");
    expect(sizeFromWidth(1000, 300, 24)).toBe("L");
  });

  it("keeps one storage key per user", () => {
    expect(layoutStorageKey(1)).not.toBe(layoutStorageKey(2));
  });
});
