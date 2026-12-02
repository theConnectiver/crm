import { beforeEach, describe, expect, it } from "vitest";
import { i18nProvider } from "../i18nProvider";
import { frenchScreenMessages } from "./index";

const templates = import.meta.glob<string>("/supabase/templates/*.html", {
  query: "?raw",
  import: "default",
  eager: true,
});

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

  it("sends the invitation and recovery e-mails in French under the COSMO CRM name", () => {
    const files = Object.entries(templates);

    expect(files.length).toBe(2);
    for (const [path, html] of files) {
      expect(html, path).toContain('<html lang="fr">');
      expect(html, path).toContain("COSMO CRM");
      expect(html, path).not.toMatch(
        /Atomic CRM|Hello|Confirm your|Reset your|See you soon|team\b/,
      );
    }
  });
});
