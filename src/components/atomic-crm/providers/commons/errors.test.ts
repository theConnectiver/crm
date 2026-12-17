import { HttpError } from "ra-core";
import { beforeEach, describe, expect, it } from "vitest";

import { errorKey, errorText } from "./errors";
import { i18nProvider } from "./i18nProvider";

const text = (error: unknown) =>
  errorText((key, options) => i18nProvider.translate(key, options), error);

describe("errorText", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });

  it("translates the domain validation error the server sends in English", () => {
    const error = new HttpError(
      "/name: must be a domain name such as example.com",
      422,
    );

    expect(text(error)).toBe(
      "Saisissez un nom de domaine valide, par exemple exemple.fr.",
    );
  });

  it("falls back to a French sentence when the validation text is unknown", () => {
    const error = new HttpError("body: must be an object", 422);

    expect(text(error)).toBe(
      "La demande a échoué. Vérifiez les valeurs saisies.",
    );
  });

  it("never shows the raw text of a server failure", () => {
    const error = new HttpError("Internal Server Error", 500);

    expect(text(error)).toBe(
      "Le serveur a rencontré un problème. Réessayez dans un instant.",
    );
  });

  it("tells a gateway failure apart from a server failure", () => {
    expect(text(new HttpError("Bad Gateway", 502))).toBe(
      "Le serveur ne répond pas. Réessayez dans un instant.",
    );
  });

  it("says the connection is lost when fetch rejects with a TypeError", () => {
    expect(text(new TypeError("Failed to fetch"))).toBe(
      "Connexion impossible. Vérifiez votre réseau, puis réessayez.",
    );
  });

  it("reads a catalogue key a client put in the message", () => {
    expect(errorKey(new HttpError("crm.errors.server", 500))).toBe(
      "crm.errors.server",
    );
  });

  it("answers with a French sentence for an error without status", () => {
    expect(text(new Error("something odd"))).toBe(
      "La demande a échoué. Vérifiez les valeurs saisies.",
    );
  });

  it("explains a delete blocked by records of other users", () => {
    const error = new HttpError("Delete blocked", 409, {
      code: "DELETE_BLOCKED_FOREIGN_CHILDREN",
      count: 2,
    });

    expect(text(error)).toBe(
      "Suppression impossible : des éléments liés appartiennent à d'autres utilisateurs.",
    );
  });
});

describe("errorText for upstream failures", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });

  it("names the mail server when it fails instead of the generic 'does not answer'", () => {
    const error = Object.assign(
      new HttpError("Le serveur ne répond pas.", 503, {
        code: "unreachable",
      }),
      { key: "crm.errors.unavailable" },
    );

    expect(text(error)).toBe(
      "Le serveur de messagerie ne répond pas correctement. Réessayez dans un instant.",
    );
  });

  it("tells that a feature is not implemented yet on a 501", () => {
    const error = new HttpError("Not available yet: user management", 501);

    expect(text(error)).toBe(
      "Cette fonction n'est pas encore disponible sur ce serveur.",
    );
  });
});

describe("errorText for each stable upstream code", () => {
  const UPSTREAM = {
    fr: "Le serveur de messagerie ne répond pas correctement. Réessayez dans un instant.",
    en: "The mail server does not respond properly. Try again in a moment.",
  };

  it.each([
    "unreachable",
    "timeout",
    "not_configured",
    "config",
    "key_refused",
  ])(
    "shows the mail-server sentence in French and English for code %s",
    async (code) => {
      const error = new HttpError("x", code === "timeout" ? 504 : 503, {
        code,
      });

      await i18nProvider.changeLocale("fr");
      expect(text(error)).toBe(UPSTREAM.fr);
      await i18nProvider.changeLocale("en");
      expect(text(error)).toBe(UPSTREAM.en);
    },
  );

  it("falls back to the status sentence for an unknown code", async () => {
    await i18nProvider.changeLocale("fr");
    const error = new HttpError("x", 503, { code: "surprise" });

    expect(text(error)).toBe(
      "Le serveur ne répond pas. Réessayez dans un instant.",
    );
  });

  it("shows the not-implemented sentence in English on a 501", async () => {
    await i18nProvider.changeLocale("en");

    expect(text(new HttpError("Not available yet", 501))).toBe(
      "This feature is not available on this server yet.",
    );
  });
});
