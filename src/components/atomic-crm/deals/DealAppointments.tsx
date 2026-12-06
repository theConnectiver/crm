import { useEffect, useState } from "react";
import { useGetIdentity, useLocale, useTranslate } from "ra-core";
import { cn } from "@/lib/utils";
import { IconAction } from "../misc/IconAction";
import { NewEventDialog } from "../calendar/editor/NewEventDialog";
import {
  createAppointmentsApi,
  type Appointment,
  type AppointmentsApi,
} from "../calendar/editor/appointmentsApi";
import { useCalendarApi } from "../calendar/views/calendarApi";

const defaultApi = createAppointmentsApi();

/**
 * The events of the signed-in user's calendar that are linked to a deal, with
 * a "Nouvel événement" action that pre-links the new one. Nothing is drawn
 * when the user has no calendar account (or the calendar is unreachable).
 */
export const DealAppointments = ({
  dealId,
  api = defaultApi,
}: {
  dealId: number;
  api?: AppointmentsApi;
}) => {
  const translate = useTranslate();
  const locale = useLocale() || "fr";
  const calendar = useCalendarApi();
  const { identity, isPending } = useGetIdentity();
  const [accountId, setAccountId] = useState<string | null>(null);
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [version, setVersion] = useState(0);
  const [creating, setCreating] = useState(false);
  const ownEmail = String(identity?.id ?? "").toLowerCase();

  useEffect(() => {
    if (isPending) return;
    let live = true;
    calendar
      .listAccounts()
      .then((list) => {
        if (!live) return;
        const own =
          list.find((a) => a.email.toLowerCase() === ownEmail) ?? list[0];
        setAccountId(own?.accountId ?? null);
      })
      .catch(() => live && setAccountId(null));
    return () => {
      live = false;
    };
  }, [calendar, isPending, ownEmail]);

  useEffect(() => {
    if (!accountId) return;
    let live = true;
    api
      .list(accountId, { dealId })
      .then((list) => live && setItems(list))
      .catch(() => live && setItems([]));
    return () => {
      live = false;
    };
  }, [api, accountId, dealId, version]);

  if (!accountId || items === null) return null;

  const when = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const sorted = [...items].sort(
    (a, b) => Date.parse(a.start) - Date.parse(b.start),
  );

  return (
    <section className="flex flex-col gap-2 border-t border-border pt-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-muted-foreground">
          {translate("crm.calendar.deal_events.title")}
        </h2>
        <IconAction
          action="newEvent"
          label={translate("crm.calendar.new_event")}
          onClick={() => setCreating(true)}
        />
      </div>
      {sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {translate("crm.calendar.deal_events.empty")}
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {sorted.map((event) => {
            const isCancelled = event.status === "cancelled";
            return (
              <li
                key={event.uid}
                className="flex flex-wrap items-baseline gap-x-2 text-sm"
              >
                <time dateTime={event.start} className="text-muted-foreground">
                  {when.format(new Date(event.start))}
                </time>
                <span
                  className={cn(
                    "min-w-0 break-words",
                    isCancelled && "text-muted-foreground line-through",
                  )}
                >
                  {event.title}
                </span>
                {isCancelled && (
                  <span className="text-xs text-muted-foreground">
                    {translate("crm.calendar.deal_events.cancelled")}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <NewEventDialog
        accountId={accountId}
        dealId={dealId}
        open={creating}
        onOpenChange={setCreating}
        onSaved={() => setVersion((v) => v + 1)}
      />
    </section>
  );
};
