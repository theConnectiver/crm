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
