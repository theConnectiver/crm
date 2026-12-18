import { beforeEach, describe, expect, it } from "vitest";
import { englishCrmMessages } from "../englishCrmMessages";
import { frenchCrmMessages } from "../frenchCrmMessages";
import { i18nProvider } from "../i18nProvider";
import { frenchScreenMessages } from "./index";

// No-break space, written as a code point so no editor turns it into a space.
const NBSP = String.fromCharCode(160);

const t = (key: string, options?: Record<string, unknown>) =>
  i18nProvider.translate(key, options);

const leaves = (value: unknown, path = ""): [string, string][] =>
  typeof value === "string"
    ? [[path, value]]
    : value && typeof value === "object"
      ? Object.entries(value).flatMap(([key, child]) =>
          leaves(child, path ? `${path}.${key}` : key),
        )
      : [];

describe("transverse French catalogue", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });

  it("drops the orphan keys that carried wrong texts", async () => {
    for (const key of [
      "crm.auth.welcome_title",
      "crm.auth.sign_in_google_workspace",
      "crm.profile.inbound.description",
      "crm.settings.title",
      "resources.deals.filters.only_mine",
      "resources.contacts.hot.empty_hint",
    ]) {
      expect(t(key), key).toBe(key);
    }
    await i18nProvider.changeLocale("en");
    expect(t("crm.auth.welcome_title")).toBe("crm.auth.welcome_title");
  });

  it("names the owner of a record 'Responsable' everywhere", () => {
    expect(t("crm.ownership.owner")).toBe("Responsable");
    expect(t("crm.ownership.owned_by", { owner: "Alice" })).toBe(
      "Responsable : Alice",
    );
    expect(
      t("resources.contacts.background.followed_by", { name: "Alice" }),
    ).toBe("Responsable : Alice");
    expect(t("resources.companies.followed_by_you")).toBe("Responsable : vous");
    expect(t("resources.contacts.filters.managed_by_me")).toBe(
      "Mes enregistrements",
    );
    expect(t("crm.common.account_manager")).toBe("Responsable");
    expect(t("resources.contacts.fields.sales_id")).toBe("Responsable");
  });

  it("names the owner 'Responsable' in the contact records, never 'Responsable de compte'", () => {
    expect(t("crm.contact_records.managed_by", { owner: "Alice" })).toBe(
      "Responsable : Alice",
    );
    expect(t("crm.contact_records.account_manager")).toBe("Responsable");
    const entries = leaves(
      (frenchScreenMessages as { crm: { contact_records: unknown } }).crm
        .contact_records,
    );
    expect(entries.length).toBeGreaterThan(5);
    for (const [key, text] of entries) {
      expect(text, key).not.toMatch(/de compte/);
    }
  });

  it("titles the administration screen like its menu entry", () => {
    expect(t("crm.server.title")).toBe(t("crm.shell.items.administration"));
  });

  it.each([
    [1, "1 jour restant", "expiré depuis 1 jour"],
    [5, "5 jours restants", "expiré depuis 5 jours"],
  ])("agrees the certificate delay with %i", (count, left, ago) => {
    expect(t("crm.system.certs.days_left", { smart_count: count })).toBe(left);
    expect(t("crm.system.certs.days_ago", { smart_count: count })).toBe(ago);
  });

  it("keeps the new error catalogue free of three dots and straight quotes", () => {
    const entries = leaves(
      (frenchScreenMessages as { crm: { errors: unknown } }).crm.errors,
    );

    expect(entries.length).toBeGreaterThan(15);
    for (const [key, text] of entries) {
      expect(text, key).not.toMatch(/\.\.\.|"/);
    }
  });

  it("writes the typographic overrides with a no-break space before : ? and inside « »", () => {
    expect(t("ra.validation.oneOf", { options: "a" })).toBe(
      `Doit être au choix${NBSP}: a`,
    );
    expect(t("ra.saved_queries.remove_label_with_name", { name: "x" })).toBe(
      `Retirer «${NBSP}x${NBSP}» de mes requêtes`,
    );
    expect(t("ra.message.unsaved_changes")).toMatch(new RegExp(`${NBSP}\\?$`));
  });

  it("has no relative-clause label or 'Voici' in the import and merge texts", () => {
    for (const key of [
      "crm.data_import.sample_hint",
      "resources.contacts.merge.what_will_be_merged",
    ]) {
      expect(t(key), key).not.toMatch(/Voici|\bque vous\b|\bCe qui\b/);
    }
  });
});

describe("legacy French catalogue parity", () => {
  it("has a French text for every key of the legacy English catalogue", () => {
    // Arrange
    const frenchKeys = new Set(leaves(frenchCrmMessages).map(([key]) => key));

    // Act
    const missing = leaves(englishCrmMessages)
      .map(([key]) => key)
      .filter((key) => !frenchKeys.has(key));

    // Assert
    expect(missing).toEqual([]);
  });
});

// Screens whose inline `t(key, "English fallback")` calls are guarded. Extend
// this list as the other screens are migrated (I18N-1c/d); there is no silent
// exception for a folder that is not listed.
const GUARDED_SOURCES = import.meta.glob(
  [
    "../../../phones/**/*.{ts,tsx}",
    "../../../calendar/**/*.{ts,tsx}",
    "!../../../**/*.test.{ts,tsx}",
  ],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

// Wrapper calls whose key is a template (`tabs.${value}`). Each one must be
// declared here with every value it can take, or the guard fails loudly.
const DYNAMIC_KEY_EXPANSIONS: Record<string, Record<string, string[]>> = {
  "DevicesPage.tsx": { "tabs.${value}": ["guide", "passwords", "ics"] },
  "AppointmentEditor.tsx": {
    "errors.${parsed.error.key}": [
      "title_required",
      "dates_required",
      "end_after_start",
      "invalid_address",
    ],
  },
};

// Keys used by a file: `translate("full.key")` plus the local wrappers
// `const t = (key, ...) => translate(`prefix.${key}`, ...)`.
const usedKeys = (file: string, source: string): string[] => {
  const base = file.split("/").pop() ?? file;
  const declared = DYNAMIC_KEY_EXPANSIONS[base] ?? {};
  const seenDynamic = new Set<string>();
  const keys = [...source.matchAll(/translate\(\s*"([\w.]+)"/g)].map(
    (m) => m[1],
  );
  for (const wrapper of source.matchAll(
    /const (\w+) = [^;]*?translate\(\s*`([\w.]*)\$\{key\}`/g,
  )) {
    const [, name, prefix] = wrapper;
    for (const call of source.matchAll(
      new RegExp(`\\b${name}\\(\\s*(["'\`])([^"'\`]+)\\1`, "g"),
    )) {
      const key = call[2];
      if (!key.includes("${")) {
        keys.push(`${prefix}${key}`);
        continue;
      }
      const values = declared[key];
      if (!values) {
        throw new Error(
          `${file}: dynamic key \`${key}\` is not declared in DYNAMIC_KEY_EXPANSIONS`,
        );
      }
      seenDynamic.add(key);
      for (const value of values) {
        keys.push(`${prefix}${key.replace(/\$\{[^}]*\}/, value)}`);
      }
    }
  }
  for (const key of Object.keys(declared)) {
    if (!seenDynamic.has(key)) {
      throw new Error(
        `${file}: declared dynamic key \`${key}\` is no longer used; remove it from DYNAMIC_KEY_EXPANSIONS`,
      );
    }
  }
  return [...new Set(keys)];
};

describe("inline fallback keys exist in both catalogues", () => {
  it.each(["fr", "en"])(
    "has every guarded key in the %s catalogue",
    async (locale) => {
      // Arrange
      await i18nProvider.changeLocale(locale);
      // The French catalogue falls back to English, so translate() cannot see
      // a key missing in French: check the French sources directly.
      const frenchKeys = new Set(
        [frenchCrmMessages, frenchScreenMessages].flatMap((catalogue) =>
          leaves(catalogue).map(([key]) => key),
        ),
      );
      const isMissing = (key: string) =>
        locale === "fr"
          ? !frenchKeys.has(key)
          : i18nProvider.translate(key) === key;
      const files = Object.entries(GUARDED_SOURCES);

      // Act
      const missing = files.flatMap(([file, source]) =>
        usedKeys(file, source)
          .filter(isMissing)
          .map((key) => `${file}: ${key}`),
      );

      // Assert
      expect(files.length).toBeGreaterThan(5);
      expect(missing).toEqual([]);
    },
  );
});
