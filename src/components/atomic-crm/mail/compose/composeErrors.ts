import type { ComposeLimits } from "./composeApi";

const MIB = 1024 * 1024;
export const megabytes = (bytes: number): number => Math.floor(bytes / MIB);

export type ComposeIssue = { key: string; params?: Record<string, unknown> };

const statusOf = (error: unknown): number | undefined =>
  typeof (error as { status?: unknown })?.status === "number"
    ? (error as { status: number }).status
    : undefined;

/**
 * The French message key for a refusal of the composer routes. The server's
 * wording is English and stable; the status and a few phrases pick the text.
 */
export function issueOf(
  error: unknown,
  limits: ComposeLimits | undefined,
): ComposeIssue {
  const status = statusOf(error);
  const text = error instanceof Error ? error.message : "";
  const max = limits ? megabytes(limits.attachmentMaxBytes) : undefined;
  if (status === 413) {
    return /^Attachment/.test(text)
      ? { key: "too_large", params: { max } }
      : { key: "message_too_large" };
  }
  if (status === 403) return { key: "forbidden_sender" };
  if (status === 409) {
    const folder = /no (\w+) folder/.exec(text)?.[1];
    return folder
      ? { key: "no_folder", params: { name: folder } }
      : { key: "generic" };
  }
  if (status === 400) {
    if (/Too many recipients/.test(text)) {
      return {
        key: "too_many_recipients",
        params: { max: limits?.maxRecipients },
      };
    }
    if (/at least one recipient/.test(text)) return { key: "no_recipient" };
    if (/Invalid (To|Cc|Bcc) address/.test(text)) {
      return { key: "invalid_address" };
    }
    if (/attachment is no longer available/i.test(text)) {
      return { key: "attachment_gone" };
    }
    return { key: "invalid" };
  }
  return { key: "generic" };
}
