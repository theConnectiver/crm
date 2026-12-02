import { describe, expect, it } from "vitest";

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
      message: expect.not.stringContaining("crm.errors."),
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
});
