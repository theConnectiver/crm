import { describe, expect, it } from "vitest";

import en from "../providers/commons/messages/system.en";
import fr from "../providers/commons/messages/system.fr";

const sources = import.meta.glob<string>(["./*.tsx", "!./*.test.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const leaves = (node: unknown, prefix = ""): string[] =>
  typeof node === "object" && node !== null
    ? Object.entries(node).flatMap(([k, v]) =>
        leaves(v, prefix ? `${prefix}.${k}` : k),
      )
    : [prefix];

const french = leaves(fr.crm.system);

describe("system screen texts", () => {
  it("has in French every key the English file has, and no other", () => {
    expect(french.sort()).toEqual(leaves(en.crm.system).sort());
  });

  it("defines in French every key the screen asks for", () => {
    const asked = Object.values(sources).flatMap((text) =>
      [...text.matchAll(/\bt\(\s*"([a-z_.]+)"/g)].map((m) => m[1]!),
    );
    const tabs = ["reports", "antispam", "logs", "certificates"].map(
      (tab) => `tabs.${tab}`,
    );
    const missing = [...asked, ...tabs].filter((key) => !french.includes(key));
    expect(asked.length).toBeGreaterThan(50);
    expect(missing).toEqual([]);
  });
});
