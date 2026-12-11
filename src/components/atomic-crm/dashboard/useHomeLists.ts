import { useQuery } from "@tanstack/react-query";
import { useDataProvider, useGetIdentity } from "ra-core";

import { useCalendarApi } from "../calendar/views/calendarApi";
import { expandEvent, type Occurrence } from "../calendar/views/recurrence";
import {
  addDays,
  dayKey,
  fieldsIn,
  instantAt,
  parseDayKey,
} from "../calendar/views/zonedTime";
import { useDealStages } from "../deals/useDealPipeline";
import type { MailMessage } from "../mail/mailbox-switch/mailApi";
import { ownAccountId } from "../mail/mailbox-switch/useMailAccounts";
import type { Deal } from "../types";
import { CLOSED_STAGES, type HomeMailApi } from "./useHomeCounts";

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Today's occurrences (browser time zone) of the user's own calendar account, cancelled ones left out, in time order. */
export const useTodayAgenda = () => {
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
    queryKey: ["home", "calendar-today-list", accountId, today],
    queryFn: async (): Promise<Occurrence[]> => {
      // No lower bound: the server filters on the first start, so a series that
      // began long ago must still come back (see calendarApi.listEventsBefore).
      const stored = await api.listEventsBefore(
        accountId!,
        `${addDays(today, 2)}T00:00:00Z`,
      );
      const from = instantAt(parseDayKey(today), zone);
      const to = instantAt(parseDayKey(addDays(today, 1)), zone);
      return stored
        .flatMap((event) => expandEvent(event, from, to, zone))
        .filter((occurrence) => occurrence.status !== "cancelled")
        .sort((a, b) => a.startMs - b.startMs);
    },
    enabled: accountId !== null,
    retry: false,
  });
  return {
    zone,
    today,
    isPending:
      identityPending ||
      accounts.isPending ||
      (accountId !== null && events.isPending),
    error: accounts.error ?? events.error,
    refetch: () =>
      void (accounts.isError ? accounts.refetch() : events.refetch()),
    items: events.data ?? [],
  };
};

const LATEST_UNREAD = 5;

/** The newest unread messages of the user's inbox: subject, sender and time only. */
export const useLatestUnread = (api: HomeMailApi) => {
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
  const messages = useQuery({
    queryKey: ["home", "mail-unread", accountId, inbox?.id],
    queryFn: async (): Promise<MailMessage[]> => {
      if (!api.listMessages) return [];
      const page = await api.listMessages(accountId!, {
        mailboxId: inbox!.id,
        unread: true,
        limit: LATEST_UNREAD,
        sort: "receivedAt",
        order: "desc",
      });
      return page.items.slice(0, LATEST_UNREAD);
    },
    enabled: accountId !== null && inbox != null,
    retry: false,
  });
  const noMailbox =
    !identityPending &&
    !accounts.isPending &&
    !accounts.error &&
    accountId === null;
  return {
    isPending:
      !noMailbox &&
      (identityPending ||
        accounts.isPending ||
        (accountId !== null && (folders.isPending || messages.isPending))),
    error: accounts.error ?? folders.error ?? messages.error,
    refetch: () =>
      void (accounts.isError
        ? accounts.refetch()
        : folders.isError
          ? folders.refetch()
          : messages.refetch()),
    items: messages.data ?? [],
  };
};

export type StageBar = { value: string; name: string; count: number };

/**
 * Open deals counted per stage of the pipeline, in the board's order. One
 * request per stage asks for a single row and reads the total, so no page of
 * deals is ever downloaded and the count is not capped.
 */
export const usePipelineStages = () => {
  const dataProvider = useDataProvider();
  const { stages, isPending: stagesPending } = useDealStages();
  const open = stages.filter((stage) => !CLOSED_STAGES.includes(stage.value));
  const counts = useQuery({
    queryKey: ["home", "pipeline", open.map((stage) => stage.value)],
    queryFn: () =>
      Promise.all(
        open.map(async (stage) => {
          const { total } = await dataProvider.getList<Deal>("deals", {
            pagination: { page: 1, perPage: 1 },
            sort: { field: "index", order: "DESC" },
            filter: { "archived_at@is": null, stage: stage.value },
          });
          return total ?? 0;
        }),
      ),
    enabled: !stagesPending,
  });
  const bars: StageBar[] = open.map((stage, index) => ({
    value: stage.value,
    name: stage.label,
    count: counts.data?.[index] ?? 0,
  }));
  return {
    isPending: stagesPending || counts.isPending,
    error: counts.error,
    refetch: () => void counts.refetch(),
    bars,
    total: bars.reduce((sum, bar) => sum + bar.count, 0),
  };
};
