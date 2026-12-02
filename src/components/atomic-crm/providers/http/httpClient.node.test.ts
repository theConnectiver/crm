import { describe, expect, it } from "vitest";

import { errorText } from "../commons/errors";
import { i18nProvider } from "../commons/i18nProvider";

import { createHttpClient } from "./httpClient";

const answering = (status: number, body: unknown, statusText = "") =>
  createHttpClient({
    fetchImpl: async () =>
      new Response(JSON.stringify(body), { status, statusText }),
  });

describe("http client failures", () => {
  it("carries a catalogue key, not 'Internal Server Error', for a 500", async () => {
    const client = answering(
      500,
      {
        statusCode: 500,
        error: "Internal Server Error",
        message: "Internal Server Error",
      },
      "Internal Server Error",
    );

    await expect(client.request("/api/x")).rejects.toMatchObject({
      status: 500,
      key: "crm.errors.server",
      message: "Le serveur a rencontré un problème. Réessayez dans un instant.",
    });
  });

  it("keeps the server sentence of a 4xx so callers can tell causes apart", async () => {
    const client = answering(409, { message: "Mailbox is not empty." });

    await expect(client.request("/api/x")).rejects.toMatchObject({
      status: 409,
      message: "Mailbox is not empty.",
    });
  });

  it("uses a catalogue key when a 4xx has no message", async () => {
    const client = answering(403, null, "Forbidden");

    await expect(client.request("/api/x")).rejects.toMatchObject({
      status: 403,
      message: "crm.errors.forbidden",
    });
  });

  const shown = async (status: number, body: unknown) => {
    await i18nProvider.changeLocale("fr");
    const error = await answering(status, body)
      .request("/api/x")
      .catch((e: unknown) => e);
    return errorText((k, o) => i18nProvider.translate(k, o), error);
  };

  it("shows the French domain sentence for a 400 'must be a domain name'", async () => {
    expect(
      await shown(400, {
        message: "/name: must be a domain name such as x.com",
      }),
    ).toBe("Saisissez un nom de domaine valide, par exemple exemple.fr.");
  });

  it("falls back to the French request sentence for an unknown 422", async () => {
    expect(await shown(422, { message: "body: must be an object" })).toBe(
      "La demande a échoué. Vérifiez les valeurs saisies.",
    );
  });

  it("shows the server sentence for a 500", async () => {
    expect(await shown(500, { message: "boom" })).toBe(
      "Le serveur a rencontré un problème. Réessayez dans un instant.",
    );
  });
});
