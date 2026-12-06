import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { AttachmentRef } from "../../mail/compose/composeApi";
import { hubKeys } from "../hubKeys";
import {
  createHubSendApi,
  type HubSendApi,
  type HubSendBody,
} from "./hubSendApi";

export type OutboxStatus = "sending" | "sent" | "failed";

/** One message sent from the composer, shown as a bubble at once. */
export type OutboxItem = {
  /** The idempotency key: one per message, kept by every retry. */
  key: string;
  address: string;
  subject: string;
  text: string;
  attachments: AttachmentRef[];
  status: OutboxStatus;
  /** Set once the server has accepted the message. */
  emailId?: string;
  body: HubSendBody;
};

const defaultApi = createHubSendApi();

const newKey = (): string => crypto.randomUUID().replaceAll("-", "");

/** The bubbles of the messages sent from this contact's composer, oldest first. */
export const useOutbox = (contactId: number | string): OutboxItem[] => {
  const client = useQueryClient();
  const key = hubKeys.outbox(contactId);
  const { data } = useQuery<OutboxItem[]>({
    queryKey: key,
    // The outbox only ever changes through `setQueryData`: a refetch keeps it.
    queryFn: () => client.getQueryData<OutboxItem[]>(key) ?? [],
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? [];
};

/**
 * Sends from the hub. The bubble is written to the cache under
 * `hubKeys.outbox` before the request leaves (status "sending"), then turns
 * "sent" or "failed". A retry sends the same idempotency key, so a message the
 * server already accepted is never sent twice.
 */
export const useHubSend = (
  contactId: number | string,
  api: HubSendApi = defaultApi,
) => {
  const client = useQueryClient();
  const key = hubKeys.outbox(contactId);

  const update = useCallback(
    (itemKey: string, patch: Partial<OutboxItem>) =>
      client.setQueryData<OutboxItem[]>(key, (items = []) =>
        items.map((i) => (i.key === itemKey ? { ...i, ...patch } : i)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client, contactId],
  );

  const run = useCallback(
    async (item: OutboxItem) => {
      try {
        const ack = await api.send(contactId, item.body);
        update(item.key, { status: "sent", emailId: ack.emailId });
        void client.invalidateQueries({
          queryKey: hubKeys.timeline(contactId),
        });
        void client.invalidateQueries({
          queryKey: hubKeys.composeContext(contactId),
        });
      } catch {
        update(item.key, { status: "failed" });
      }
    },
    [api, client, contactId, update],
  );

  /**
   * `draft` resolves to the id of the draft this message replaces (or
   * undefined); the bubble does not wait for it.
   */
  const send = useCallback(
    (
      message: Omit<HubSendBody, "idempotencyKey" | "draftId"> & {
        text: string;
      },
      draft: Promise<string | undefined>,
    ) => {
      const { text, ...rest } = message;
      const body: HubSendBody = { ...rest, idempotencyKey: newKey() };
      const item: OutboxItem = {
        key: body.idempotencyKey,
        address: body.addressId,
        subject: body.subject,
        text,
        attachments: body.attachments,
        status: "sending",
        body,
      };
      client.setQueryData<OutboxItem[]>(key, (items = []) => [...items, item]);
      void draft.then((draftId) => {
        const withDraft = draftId ? { ...body, draftId } : body;
        update(item.key, { body: withDraft });
        return run({ ...item, body: withDraft });
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client, contactId, run, update],
  );

  const retry = useCallback(
    (item: OutboxItem) => {
      if (item.status !== "failed") return;
      update(item.key, { status: "sending" });
      void run(item);
    },
    [run, update],
  );

  return { send, retry };
};
