import { i18nProvider } from "../../providers/commons/i18nProvider";
import { folderLabel } from "./folderLabel";

describe("folderLabel", () => {
  it("names system folders by their role in French, whatever name the server stores", async () => {
    await i18nProvider.changeLocale("fr");
    const t = (key: string) => i18nProvider.translate(key);

    expect(folderLabel({ name: "Inbox", role: "inbox" }, t)).toBe("Réception");
    expect(folderLabel({ name: "Sent Items", role: "sent" }, t)).toBe(
      "Envoyés",
    );
    expect(folderLabel({ name: "Drafts", role: "drafts" }, t)).toBe(
      "Brouillons",
    );
    expect(folderLabel({ name: "Deleted", role: "trash" }, t)).toBe(
      "Corbeille",
    );
    expect(folderLabel({ name: "Spam", role: "junk" }, t)).toBe("Pourriel");
  });

  it("keeps the own name of a folder without a known role", async () => {
    await i18nProvider.changeLocale("fr");
    const t = (key: string) => i18nProvider.translate(key);

    expect(folderLabel({ name: "Clients", role: null }, t)).toBe("Clients");
    expect(folderLabel({ name: "Misc", role: "important" }, t)).toBe("Misc");
  });
});

describe("folderLabel without a role", () => {
  const t = async () => {
    await i18nProvider.changeLocale("fr");
    return (key: string) => i18nProvider.translate(key);
  };

  it("translates the well-known names of top-level folders that carry no role", async () => {
    const translate = await t();

    expect(folderLabel({ name: "Trash", role: null }, translate)).toBe(
      "Corbeille",
    );
    expect(folderLabel({ name: "sent messages", role: null }, translate)).toBe(
      "Envoyés",
    );
    expect(folderLabel({ name: "Junk", role: null }, translate)).toBe(
      "Pourriel",
    );
  });

  it("never shows two Corbeille: the original name follows when the real trash exists", async () => {
    const translate = await t();
    const all = [
      { name: "Deleted", role: "trash" },
      { name: "Trash", role: null },
    ];

    expect(folderLabel(all[0], translate, all)).toBe("Corbeille");
    expect(folderLabel(all[1], translate, all)).toBe("Corbeille (Trash)");
  });

  it("keeps the name of a subfolder called Archive", async () => {
    const translate = await t();

    expect(
      folderLabel({ name: "Archive", role: null, depth: 1 }, translate),
    ).toBe("Archive");
  });
});
