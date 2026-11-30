import { useQuery } from "@tanstack/react-query";
import { useGetIdentity, useGetList } from "ra-core";
import { createMailApi, type MailApi } from "../mail/mailbox-switch/mailApi";
import type { Contact } from "../types";

export type Sender = { email: string; name: string | null };

const INBOX_PAGE = 100;
const ALL_CONTACTS = 1000;

const defaultApi = createMailApi();

/**
 * Senders of the latest messages in the person's own Inbox that have no card
 * yet. Built on the existing mail routes and the contacts list; nothing new is
 * asked of the server. `available` is false when the mailbox cannot be read, so
 * the screen does not draw a list it cannot fill.
 */
export const useUnknownSenders = (api: MailApi = defaultApi) => {
  const { identity } = useGetIdentity();
  const me = typeof identity?.id === "string" ? identity.id.toLowerCase() : "";
  const { data: contacts } = useGetList<Pick<Contact, "id" | "email_jsonb">>(
    "contacts",
    { pagination: { page: 1, perPage: ALL_CONTACTS } },
  );
  const { data: senders, isError } = useQuery({
    queryKey: ["contacts-module", "inbox-senders", me],
    enabled: me !== "",
    retry: false,
    queryFn: async (): Promise<Sender[]> => {
      const accounts = await api.listAccounts();
      const account =
        accounts.find((a) => a.email.toLowerCase() === me) ??
        (accounts.length === 1 ? accounts[0] : undefined);
      if (!account) throw new Error("no own mailbox");
      const boxes = await api.listMailboxes(account.accountId);
      const inbox = boxes.find((b) => b.role === "inbox");
      if (!inbox) throw new Error("no inbox");
      const page = await api.listMessages(account.accountId, {
        mailboxId: inbox.id,
        limit: INBOX_PAGE,
      });
      return page.items.flatMap((m) => m.from);
    },
  });

  if (isError || !senders || !contacts) {
    return { available: false, senders: [] as Sender[] };
  }
  const known = new Set(
    contacts.flatMap((c) =>
      (c.email_jsonb ?? []).map((e) => e.email.toLowerCase()),
    ),
  );
  const seen = new Set<string>();
  const missing: Sender[] = [];
  for (const sender of senders) {
    const key = sender.email.toLowerCase();
    if (key === me || known.has(key) || seen.has(key)) continue;
    seen.add(key);
    missing.push({ email: sender.email, name: sender.name });
  }
  return { available: true, senders: missing };
};
