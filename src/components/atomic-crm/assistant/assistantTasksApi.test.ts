import { describe, expect, it } from "vitest";

import type { HttpClient } from "../providers/http/httpClient";
import { createAssistantTasksApi } from "./assistantTasksApi";

const clientFailing = (status: number | undefined): HttpClient =>
  ({
    request: async () => {
      throw Object.assign(new Error("failed"), { status });
    },
  }) as unknown as HttpClient;

describe("assistant tasks api isEnabled", () => {
  it("reports disabled when the gate answers 409", async () => {
    expect(await createAssistantTasksApi(clientFailing(409)).isEnabled()).toBe(
      false,
    );
  });

  it("reports unknown, not disabled, when the session is not allowed to ask (403)", async () => {
    expect(await createAssistantTasksApi(clientFailing(403)).isEnabled()).toBe(
      null,
    );
  });

  it("reports enabled when the gate lets the call through", async () => {
    const client = {
      request: async () => ({ data: {} }),
    } as unknown as HttpClient;
    expect(await createAssistantTasksApi(client).isEnabled()).toBe(true);
  });
});
