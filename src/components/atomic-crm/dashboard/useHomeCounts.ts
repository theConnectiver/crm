import { useQuery } from "@tanstack/react-query";
import { useGetIdentity, useGetList } from "ra-core";

import { useCalendarApi } from "../calendar/views/calendarApi";
import { expandEvent } from "../calendar/views/recurrence";
import {
  addDays,
  dayKey,
  fieldsIn,
  instantAt,
  parseDayKey,
} from "../calendar/views/zonedTime";
import { createMailApi, type MailApi } from "../mail/mailbox-switch/mailApi";
import { ownAccountId } from "../mail/mailbox-switch/useMailAccounts";
import { useMyUserId } from "../tasks/useMyUserId";
import type { Task } from "../types";

/** The part of the mail client the home counts need (a test passes a fake). */
export type HomeMailApi = Pick<MailApi, "listAccounts" | "listMailboxes">;

export const defaultMailApi: HomeMailApi = createMailApi();

/** Stages that end a deal: the server's own list of closed stages. */
export const CLOSED_STAGES = ["won", "lost"];

// The records API caps a page at 1000, as the deals board does.
const PAGE_CAP = 1000;

/** A count for the start page: a loading flag, an error with its retry and the number. */
export type Tally = {
  isPending: boolean;
  error: unknown;
  refetch: () => void;
  count: number;
};

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Unread messages of the inbox of the signed-in user's own mailbox. */
export const useUnreadMail = (api: HomeMailApi): Tally => {
  const { data: identity, isPending: identityPending } = useGetIdentity();
  const accounts = useQuery({
    queryKey: ["mail", "accounts"],
    queryFn: () => api.listAccounts(),
    retry: false,
  });
  const accountId = identityPending
    ? null
    : ownAccountId(accounts.data, identity?.id);
  const folders = useQuery({
    queryKey: ["mail", accountId, "folders"],
    queryFn: () => api.listMailboxes(accountId!),
    enabled: accountId !== null,
    retry: false,
  });
  const inbox = folders.data?.find((box) => box.role === "inbox");
  return {
    isPending:
      identityPending ||
      accounts.isPending ||
      (accountId !== null && folders.isPending),
    error: accounts.error ?? folders.error,
    refetch: () =>
      void (accounts.isError ? accounts.refetch() : folders.refetch()),
    count: inbox?.unreadEmails ?? 0,
  };
};

/** Today's events (in the browser time zone) of the signed-in user's own calendar account, cancelled ones left out. */
export const useTodayEvents = (): Tally & { today: string } => {
  const api = useCalendarApi();
  const { data: identity, isPending: identityPending } = useGetIdentity();
  const zone = browserZone();
  const today = dayKey(fieldsIn(Date.now(), zone));
  const accounts = useQuery({
    queryKey: ["home", "calendar-accounts"],
    queryFn: () => api.listAccounts(),
    retry: false,
  });
  const accountId = identityPending
    ? null
    : ownAccountId(accounts.data, identity?.id);
  const events = useQuery({
    queryKey: ["home", "calendar-today", accountId, today],
    queryFn: async () => {
      const stored = await api.listEventsBefore(
        accountId!,
        `${addDays(today, 2)}T00:00:00Z`,
      );
      const from = instantAt(parseDayKey(today), zone);
      const to = instantAt(parseDayKey(addDays(today, 1)), zone);
      return stored
        .flatMap((event) => expandEvent(event, from, to, zone))
        .filter((occurrence) => occurrence.status !== "cancelled").length;
    },
    enabled: accountId !== null,
    retry: false,
  });
  return {
    today,
    isPending:
      identityPending ||
      accounts.isPending ||
      (accountId !== null && events.isPending),
    error: accounts.error ?? events.error,
    refetch: () =>
      void (accounts.isError ? accounts.refetch() : events.refetch()),
    count: events.data ?? 0,
  };
};

/** The signed-in user's open tasks (no done date), soonest due first: one load for the whole cockpit. */
export const useOpenTasks = () => {
  const myId = useMyUserId();
  const { data, isPending, error, refetch } = useGetList<Task>(
    "tasks",
    {
      pagination: { page: 1, perPage: PAGE_CAP },
      sort: { field: "due_date", order: "ASC" },
      filter: { owner_id: myId, "done_date@is": null },
    },
    { enabled: myId != null },
  );
  return {
    tasks: (data ?? []).filter((task) => !task.done_date),
    isPending: myId == null || isPending,
    error,
    refetch: () => void refetch(),
  };
};
