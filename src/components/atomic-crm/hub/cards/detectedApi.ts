import {
  createHttpClient,
  type HttpClient,
} from "../../providers/http/httpClient";

/** Client of the undo route of an automatic insertion (HUB-12). */
export const createDetectedApi = (client: HttpClient = createHttpClient()) => ({
  /**
   * Removes the event the server added by itself. `logId` is the undo token
   * the timeline item carries. Rejects with a 409 when the user changed the
   * event since.
   */
  async undo(logId: number): Promise<void> {
    await client.request(
      `/api/intake/${encodeURIComponent(String(logId))}/undo`,
      { method: "POST" },
    );
  },
});

export type DetectedApi = ReturnType<typeof createDetectedApi>;
