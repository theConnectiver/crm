import { i18nProvider } from "../providers/commons/i18nProvider";

describe("contact merge dialog texts (French)", () => {
  beforeAll(async () => {
    await i18nProvider.changeLocale("fr");
  });

  const t = (key: string, smart_count?: number) =>
    i18nProvider.translate(`resources.contacts.merge.${key}`, { smart_count });

  it("titles the list of merged data without a relative-clause opening", () => {
    expect(t("what_will_be_merged")).toBe("Données fusionnées :");
  });

  it.each([
    ["notes_moved", 1, "1 note rejoint le contact conservé"],
    ["notes_moved", 2, "2 notes rejoignent le contact conservé"],
    ["tasks_moved", 1, "1 tâche rejoint le contact conservé"],
    ["tasks_moved", 3, "3 tâches rejoignent le contact conservé"],
    ["deals_moved", 1, "1 affaire change de contact"],
    ["deals_moved", 2, "2 affaires changent de contact"],
    ["emails_moved", 1, "1 adresse e-mail s’ajoute au contact conservé"],
    ["emails_moved", 2, "2 adresses e-mail s’ajoutent au contact conservé"],
    ["phones_moved", 1, "1 numéro de téléphone s’ajoute au contact conservé"],
    [
      "phones_moved",
      2,
      "2 numéros de téléphone s’ajoutent au contact conservé",
    ],
  ])("agrees %s with a count of %i", (key, count, expected) => {
    expect(t(key, count)).toBe(expected);
  });
});
