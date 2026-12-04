// Minimal typing of the parts of `web-push` 4.0.0 we use (no @types package).
declare module "web-push" {
  import type { Agent } from "node:https";
  export type PushSubscription = {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };
  export type RequestOptions = {
    vapidDetails?: { subject: string; publicKey: string; privateKey: string };
    TTL?: number;
    urgency?: "very-low" | "low" | "normal" | "high";
    topic?: string;
    timeout?: number;
    /** https.Agent used for the request (web-push ignores it if not an Agent). */
    agent?: Agent;
  };
  export type RequestDetails = {
    endpoint: string;
    method: string;
    headers: Record<string, string>;
    body: Buffer | null;
    timeout?: number;
  };
  export class WebPushError extends Error {
    statusCode: number;
  }
  export function sendNotification(
    subscription: PushSubscription,
    payload: string,
    options?: RequestOptions,
  ): Promise<{ statusCode: number }>;
  export function generateRequestDetails(
    subscription: PushSubscription,
    payload: string,
    options?: RequestOptions,
  ): RequestDetails;
  const webpush: {
    sendNotification: typeof sendNotification;
    generateRequestDetails: typeof generateRequestDetails;
  };
  export default webpush;
}
