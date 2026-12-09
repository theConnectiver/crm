import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";

export type TaskStatus = "queued" | "running" | "done" | "failed";

export type TraceStep =
  | {
      kind: "tool";
      name: string;
      isError: boolean;
      pendingActionId?: number;
    }
  | { kind: "refused"; name: string; reason: string };

export type AssistantTask = {
  id: number;
  task: string;
  status: TaskStatus;
  createdAt: number;
  finishedAt: number | null;
  answer: string | null;
  error: string | null;
  trace: { steps?: TraceStep[] } | null;
  /** Ids of the held actions, which wait in the approval queue. */
  heldActions: number[];
};

/** `enabled` is false while an administrator has the assistant switched off. */
export type AssistantOverview = { enabled: boolean; tasks: AssistantTask[] };

/** Client of `/api/assistant/tasks` (session). */
export const createAssistantTasksApi = (
  client: HttpClient = createHttpClient(),
) => ({
  async list(): Promise<AssistantOverview> {
    return (await client.request<AssistantOverview>("/api/assistant/tasks"))
      .data;
  },
  async ask(task: string): Promise<AssistantTask> {
    return (
      await client.request<AssistantTask>("/api/assistant/tasks", {
        method: "POST",
        json: { task },
      })
    ).data;
  },
});
export type AssistantTasksApi = ReturnType<typeof createAssistantTasksApi>;
