import { describe, expect, it } from "vitest";

import type { HttpClient } from "../providers/http/httpClient";
import { createAssistantTasksApi } from "./assistantTasksApi";

describe("assistant tasks api list", () => {
  it("returns the on/off state with the tasks from the session endpoint", async () => {
    const paths: string[] = [];
    const client = {
      request: async (path: string) => (
        paths.push(path),
        { data: { enabled: false, tasks: [] } }
      ),
    } as unknown as HttpClient;
    expect(await createAssistantTasksApi(client).list()).toEqual({
      enabled: false,
      tasks: [],
    });
    expect(paths).toEqual(["/api/assistant/tasks"]);
  });
});
