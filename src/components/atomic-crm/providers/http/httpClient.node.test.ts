import { afterEach, describe, expect, it, vi } from "vitest";

import { errorText } from "../commons/errors";
import { i18nProvider } from "../commons/i18nProvider";

import { REQUEST_TIMEOUT_MS, createHttpClient } from "./httpClient";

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

const hanging = (init?: RequestInit) =>
  new Promise<Response>((_, reject) =>
    init?.signal?.addEventListener("abort", () =>
      reject(init.signal?.reason ?? new DOMException("aborted", "AbortError")),
    ),
  );

describe("http client timeout and cancellation", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fails with a translated timeout error when the server never answers", async () => {
    vi.useFakeTimers();
    const client = createHttpClient({
      fetchImpl: async (_url, init) => hanging(init),
    });

    let settled = false;
    const outcome = client
      .request("/api/x")
      .catch((error: unknown) => error)
      .finally(() => {
        settled = true;
      });

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    expect(await outcome).toMatchObject({
      name: "TimeoutError",
      key: "crm.errors.timeout",
      message: i18nProvider.translate("crm.errors.timeout"),
    });
  });

  it("rejects at once with a silent AbortError when the caller aborts", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const client = createHttpClient({
      fetchImpl: async (_url, init) => hanging(init),
    });

    let settled = false;
    const outcome = client
      .request("/api/x", { signal: controller.signal })
      .catch((error: unknown) => error)
      .finally(() => {
        settled = true;
      });
    controller.abort();

    // No timer advance: the rejection must not wait for the 20 s ceiling.
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(true);
    const error = await outcome;
    expect(error).not.toHaveProperty("key", "crm.errors.timeout");
    expect((error as Error).name).toBe("AbortError");
  });

  it("answers a normal request and gives uploads no default timeout", async () => {
    vi.useFakeTimers();
    const client = createHttpClient({
      fetchImpl: async () => new Response(JSON.stringify({ ok: true })),
    });

    await expect(client.request("/api/x")).resolves.toMatchObject({
      data: { ok: true },
    });

    const slow = createHttpClient({
      fetchImpl: async (_url, init) =>
        new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal));
          setTimeout(() => resolve(new Response("{}")), REQUEST_TIMEOUT_MS * 2);
        }),
    });
    const upload = slow.request("/api/up", {
      method: "POST",
      file: new File(["x"], "x.txt"),
    });
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS * 2);
    await expect(upload).resolves.toBeDefined();
  });
});
