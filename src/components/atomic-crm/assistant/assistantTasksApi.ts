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

/** Client of `/api/assistant/tasks` (session). */
export const createAssistantTasksApi = (
  client: HttpClient = createHttpClient(),
) => ({
  async list(): Promise<AssistantTask[]> {
    return (await client.request<AssistantTask[]>("/api/assistant/tasks")).data;
  },
  async ask(task: string): Promise<AssistantTask> {
    return (
      await client.request<AssistantTask>("/api/assistant/tasks", {
        method: "POST",
        json: { task },
      })
    ).data;
  },
  /**
   * True when the assistant is switched on, false when it is off; null when
   * this session cannot tell (the gate is admin-only: a 403 is "unknown" and
   * the 409 of the task creation then reports the disabled state).
   */
  async isEnabled(): Promise<boolean | null> {
    try {
      await client.request("/api/admin/assistant-config/start", {
        method: "POST",
        json: {},
      });
      return true;
    } catch (e) {
      const status = (e as { status?: number }).status;
      return status === 409 ? false : null;
    }
  },
});
export type AssistantTasksApi = ReturnType<typeof createAssistantTasksApi>;
