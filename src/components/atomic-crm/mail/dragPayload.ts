import type { DragEvent } from "react";

/** MIME type of a mail drag (the contract is documented in the INT-8 spec). */
export const MAIL_DRAG_TYPE = "application/x-cosmo-mail";

const MAX_MESSAGES = 50;

export type MailDragMessage = {
  id: string;
  threadId: string | null;
  subject: string;
};

export type MailDragPayload = {
  v: 1;
  /** The mail account id. Untrusted by a target: the server checks ownership. */
  accountId: string;
  messages: MailDragMessage[];
};

type DragData = Pick<
  DataTransfer,
  "types" | "getData" | "setData" | "effectAllowed"
>;

/** Writes the payload (and a plain-text fallback) into a drag started on a mail row. */
export function writeMailDrag(data: DragData, payload: MailDragPayload): void {
  data.setData(MAIL_DRAG_TYPE, JSON.stringify(payload));
  data.setData("text/plain", payload.messages.map((m) => m.subject).join("\n"));
  data.effectAllowed = "copyMove";
}

/** True when the drag carries a mail. Only the types are readable during dragover. */
export const hasMailDrag = (
  data: Pick<DataTransfer, "types"> | null | undefined,
): boolean => Array.from(data?.types ?? []).includes(MAIL_DRAG_TYPE);

const isMessage = (value: unknown): value is MailDragMessage => {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === "string" &&
    m.id !== "" &&
    (m.threadId === null || typeof m.threadId === "string") &&
    typeof m.subject === "string"
  );
};

/** The payload of a mail drag, or null when the drag holds none or an invalid one. */
export function readMailDrag(
  data: DragData | null | undefined,
): MailDragPayload | null {
  if (!data || !hasMailDrag(data)) return null;
  try {
    const value = JSON.parse(data.getData(MAIL_DRAG_TYPE)) as Record<
      string,
      unknown
    >;
    if (
      value.v !== 1 ||
      typeof value.accountId !== "string" ||
      value.accountId === "" ||
      !Array.isArray(value.messages) ||
      value.messages.length < 1 ||
      value.messages.length > MAX_MESSAGES ||
      !value.messages.every(isMessage)
    ) {
      return null;
    }
    return {
      v: 1,
      accountId: value.accountId,
      messages: value.messages.map((m) => ({
        id: m.id,
        threadId: m.threadId,
        subject: m.subject,
      })),
    };
  } catch {
    return null;
  }
}

/** `onDragStart` of a mail row: the row carries this one message. */
export const startMailDrag = (
  event: DragEvent<HTMLElement>,
  accountId: string,
  message: MailDragMessage,
): void =>
  writeMailDrag(event.dataTransfer, { v: 1, accountId, messages: [message] });
