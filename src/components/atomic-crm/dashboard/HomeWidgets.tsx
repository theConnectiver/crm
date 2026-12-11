import { CalendarDays, Inbox, Kanban } from "lucide-react";
import { useLocale, useTranslate } from "ra-core";
import { Link } from "react-router";

import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { defaultMailApi, type HomeMailApi } from "./useHomeCounts";
import {
  useLatestUnread,
  usePipelineStages,
  useTodayAgenda,
} from "./useHomeLists";

const ROW =
  "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm outline-0 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

const Loading = () => (
  <div aria-busy="true" className="flex flex-col gap-2">
    {[0, 1, 2].map((index) => (
      <Skeleton key={index} className="h-10 w-full" />
    ))}
  </div>
);

/** Today's events of the user's calendar: time and title, each opening the day. */
export const AgendaWidget = () => {
  const translate = useTranslate();
  const locale = useLocale();
  const agenda = useTodayAgenda();
  if (agenda.isPending) return <Loading />;
  if (agenda.error) {
    return <ErrorState error={agenda.error} onRetry={agenda.refetch} />;
  }
  if (!agenda.items.length) {
    return (
      <EmptyState
        icon={CalendarDays}
        headingLevel={3}
        title={translate("crm.home.no_agenda")}
      />
    );
  }
  const allDay = translate("crm.home.all_day");
  const untitled = translate("crm.home.untitled_event");
  const clock = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: agenda.zone,
  });
  return (
    <ul className="flex flex-col gap-1">
      {agenda.items.map((event) => (
        <li key={event.key}>
          <Link to={`/calendar?date=${agenda.today}`} className={ROW}>
            <span className="w-14 shrink-0 text-muted-foreground tabular-nums">
              {event.allDay ? allDay : clock.format(event.startMs)}
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">
              {event.title || untitled}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
};

/** The latest unread subjects with sender and time; the message body is never read here. */
export const UnreadMailWidget = ({
  mailApi = defaultMailApi,
}: {
  mailApi?: HomeMailApi;
}) => {
  const translate = useTranslate();
  const locale = useLocale();
  const mail = useLatestUnread(mailApi);
  if (mail.isPending) return <Loading />;
  if (mail.error) {
    return <ErrorState error={mail.error} onRetry={mail.refetch} />;
  }
  if (!mail.items.length) {
    return (
      <EmptyState
        icon={Inbox}
        headingLevel={3}
        title={translate("crm.home.no_unread")}
      />
    );
  }
  const noSubject = translate("crm.home.no_subject");
  const now = new Date();
  const time = (iso: string | null) => {
    if (!iso) return "";
    const at = new Date(iso);
    return at.toDateString() === now.toDateString()
      ? at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
      : at.toLocaleDateString(locale, { day: "numeric", month: "short" });
  };
  return (
    <ul className="flex flex-col gap-1">
      {mail.items.map((message) => {
        const sender = message.from[0];
        return (
          <li key={`${message.accountId ?? ""}${message.id}`}>
            <Link to="/mail" className={ROW}>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">
                  {message.subject || noSubject}
                </span>
                <span className="truncate text-muted-foreground">
                  {sender?.name || sender?.email || ""}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {time(message.receivedAt)}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
};

/** Open deals per stage as horizontal bars, drawn with plain elements (no chart library). */
export const PipelineWidget = () => {
  const translate = useTranslate();
  const pipeline = usePipelineStages();
  if (pipeline.isPending) return <Loading />;
  if (pipeline.error) {
    return <ErrorState error={pipeline.error} onRetry={pipeline.refetch} />;
  }
  if (pipeline.total === 0) {
    return (
      <EmptyState
        icon={Kanban}
        headingLevel={3}
        title={translate("crm.home.no_pipeline")}
      />
    );
  }
  const peak = Math.max(...pipeline.bars.map((bar) => bar.count), 1);
  return (
    <ul className="flex flex-col gap-3" data-testid="home-pipeline-bars">
      {pipeline.bars.map((bar) => (
        <li key={bar.value} className="flex flex-col gap-1 text-sm">
          <Link
            to="/deals"
            className="flex items-baseline justify-between gap-3 rounded-md max-md:min-h-11 max-md:items-center outline-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span className="truncate">{bar.name}</span>
            <span className="font-medium tabular-nums">{bar.count}</span>
          </Link>
          <span
            aria-hidden="true"
            className="h-2 overflow-hidden rounded-full bg-muted"
          >
            <span
              className="block h-full rounded-full bg-brand"
              style={{ width: `${(bar.count / peak) * 100}%` }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
};
