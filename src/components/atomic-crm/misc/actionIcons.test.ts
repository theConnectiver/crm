import * as lucide from "lucide-react";
import { NAV_ITEMS } from "../layout/navModel";
import { ACTION_ICONS, COMPOSED_ICONS } from "./actionIcons";

// Screens converted to icon buttons (UX-IconActions-1 and 2).
const screens = import.meta.glob(
  [
    "../mail/**/*.tsx",
    "../calendar/**/*.tsx",
    "../layout/**/*.tsx",
    "../dashboard/**/*.tsx",
    "../contacts/**/*.tsx",
    "../companies/**/*.tsx",
    "../deals/**/*.tsx",
    "../tasks/**/*.tsx",
    "../notes/**/*.tsx",
    "../tags/**/*.tsx",
    "../settings/**/*.tsx",
    "../admin/**/*.tsx",
    "../system/**/*.tsx",
    "../ai-access/**/*.tsx",
    "../phones/**/*.tsx",
    "../dataImport/**/*.tsx",
    "../misc/**/*.tsx",
    "../../admin/**/*.tsx",
    "!../**/*.stories.tsx",
    "!../misc/IconAction.tsx",
    "!../misc/actionIcons.ts",
    "!../**/*.test.tsx",
  ],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

const registry = Object.entries(ACTION_ICONS);

describe("the action icon registry", () => {
  it("gives every action its own icon", () => {
    const seen = new Map<unknown, string>();
    const shared: string[] = [];
    for (const [action, icon] of registry) {
      const first = seen.get(icon);
      if (first) shared.push(`${first} and ${action}`);
      else seen.set(icon, action);
    }
    expect(shared).toEqual([]);
  });

  it("never reuses the icon of a sidebar entry for an action", () => {
    const nav = new Set<unknown>(NAV_ITEMS.map((entry) => entry.icon));
    const clash = registry
      .filter(([, icon]) => nav.has(icon))
      .map(([action]) => action);
    expect(clash).toEqual([]);
  });

  it("only holds lucide icons", () => {
    const known = new Set<unknown>([
      ...Object.values(lucide),
      ...COMPOSED_ICONS,
    ]);
    const stray = registry
      .filter(([, icon]) => !known.has(icon))
      .map(([action]) => action);
    expect(stray).toEqual([]);
  });
});

describe("the converted screens", () => {
  const importedIcons = (source: string): string[] =>
    [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/g)]
      .flatMap((match) => match[1].split(","))
      .map((part) => part.trim().split(/\s+as\s+/)[0])
      .filter(Boolean);

  it("find the screens to check", () => {
    expect(Object.keys(screens).length).toBeGreaterThan(20);
  });

  it("draw an action icon only through the registry", () => {
    const action = new Set<unknown>(Object.values(ACTION_ICONS));
    const offenders = Object.entries(screens).flatMap(([path, source]) =>
      importedIcons(source)
        .filter((name) =>
          action.has((lucide as unknown as Record<string, unknown>)[name]),
        )
        .map((name) => `${path}: ${name}`),
    );
    expect(offenders).toEqual([]);
  });

  it("keep no native title tooltip on a control (the tooltip component names it)", () => {
    const offenders = Object.entries(screens)
      .filter(([, source]) =>
        /<(Button|IconAction)\b[^>]*\btitle=/s.test(source),
      )
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});
