import { splitQuoted } from "./splitQuoted";

describe("splitQuoted", () => {
  it("keeps a body without quotation whole", () => {
    expect(splitQuoted("Bonjour,\n\nMerci pour le devis.\n")).toEqual({
      fresh: "Bonjour,\n\nMerci pour le devis.",
      quoted: "",
    });
  });

  it("cuts at a French attribution line and quotes everything after it", () => {
    const text =
      "Merci, c'est validé.\n\nLe lun. 5 déc. 2026 à 10:00, Ada <ada@example.test> a écrit :\n> Voici le devis.\n> Cordialement";
    expect(splitQuoted(text)).toEqual({
      fresh: "Merci, c'est validé.",
      quoted:
        "Le lun. 5 déc. 2026 à 10:00, Ada <ada@example.test> a écrit :\n> Voici le devis.\n> Cordialement",
    });
  });

  it("cuts at an attribution wrapped over two lines", () => {
    const text =
      "OK pour moi.\n\nLe lun. 5 déc. 2026 à 10:00, Ada Lovelace <ada@example.test>\na écrit :\n> Voici le devis.";
    expect(splitQuoted(text).fresh).toBe("OK pour moi.");
    expect(splitQuoted(text).quoted).toContain("> Voici le devis.");
  });

  it("cuts at an English attribution", () => {
    const text =
      "Sounds good.\n\nOn Mon, Dec 5, 2026 at 10:00 AM Ada wrote:\n> The quote";
    expect(splitQuoted(text)).toEqual({
      fresh: "Sounds good.",
      quoted: "On Mon, Dec 5, 2026 at 10:00 AM Ada wrote:\n> The quote",
    });
  });

  it("cuts at a bare quoted line and at an original-message separator", () => {
    expect(splitQuoted("Yes.\n> old text").fresh).toBe("Yes.");
    expect(
      splitQuoted("Yes.\n-----Message d'origine-----\nDe : Ada").quoted,
    ).toContain("Message d'origine");
  });

  it("cuts at an Outlook header block", () => {
    const text =
      "Réponse courte.\n\nDe : Ada <ada@example.test>\nEnvoyé : lundi 5 décembre 2026 10:00\nÀ : moi\nObjet : Devis\n\nTexte";
    expect(splitQuoted(text).fresh).toBe("Réponse courte.");
    expect(splitQuoted(text).quoted.startsWith("De : Ada")).toBe(true);
  });

  it("does not cut a line that merely starts with De: when no header follows", () => {
    expect(splitQuoted("De : moi, un simple libellé").fresh).toBe(
      "De : moi, un simple libellé",
    );
  });

  it("returns an empty new part when the whole body is a quotation", () => {
    expect(splitQuoted("> a\n> b")).toEqual({ fresh: "", quoted: "> a\n> b" });
  });

  it("returns nothing for a text part that is really HTML", () => {
    expect(splitQuoted("<!DOCTYPE html><html><body>Hi</body></html>")).toEqual({
      fresh: "",
      quoted: "",
    });
  });

  it("reads Windows line endings", () => {
    expect(splitQuoted("Hello\r\n> quoted").fresh).toBe("Hello");
  });
});
