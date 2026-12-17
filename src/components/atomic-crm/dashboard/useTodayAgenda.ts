import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useGetIdentity } from "ra-core";
import { useCalendarApi } from "../calendar/views/calendarApi";
import {
  createAppointmentsApi,
  type Appointment,
} from "../calendar/editor/appointmentsApi";
import { ownAccountId } from "../mail/mailbox-switch/useMailAccounts";
import { dayKey, fieldsIn } from "../calendar/views/zonedTime";
import type { Task } from "../types";
import type { AgendaItem } from "./agendaItems";

/** Shared appointments client; list(accountId) loads that account's events. */
const appointmentsApi = createAppointmentsApi();

const eventTimeFormat = (zone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: zone,
  });

/**
 * Local calendar day of a due date. Date-only values are already a civil day;
 * timestamps are converted into `zone`.
 */
const dueDateKey = (dueDate: string, zone: string): string => {
  if (dueDate.length <= 10) return dueDate.slice(0, 10);
  return dayKey(fieldsIn(Date.parse(dueDate), zone));
};

/**
 * Pure merge of today's non-cancelled appointments and open tasks.
 * All-day events sort first (sortMs 0); open tasks sort after every event.
 */
export const todayAgendaItems = (
  appointments: Appointment[],
  tasks: Task[],
  now: number,
  zone: string,
): AgendaItem[] => {
  const today = dayKey(fieldsIn(now, zone));
  const formatTime = eventTimeFormat(zone);

  const events: AgendaItem[] = appointments
    .filter((appointment) => {
      if (appointment.status === "cancelled") return false;
      if (appointment.allDay) return appointment.start.slice(0, 10) === today;
      return dayKey(fieldsIn(Date.parse(appointment.start), zone)) === today;
    })
    .map((appointment) => ({
      key: "event:" + appointment.uid,
      kind: "event" as const,
      title: appointment.title,
      time: appointment.allDay
        ? null
        : formatTime.format(new Date(appointment.start)),
      sortMs: appointment.allDay ? 0 : Date.parse(appointment.start),
      contactId: appointment.contactId,
      location: appointment.location,
    }));

  const openTasks: AgendaItem[] = tasks
    .filter(
      (task) => !task.done_date && dueDateKey(task.due_date, zone) === today,
    )
    .map((task) => ({
      key: "task:" + task.id,
      kind: "task" as const,
      title: task.text,
      time: null,
      sortMs: Number.MAX_SAFE_INTEGER,
      contactId: task.contact_id,
      location: null,
    }));

  // Stable ascending sort on a fresh array (equal sortMs keeps insertion order).
  return [...events, ...openTasks].sort((a, b) => a.sortMs - b.sortMs);
};

/**
 * Today's agenda for the signed-in user: calendar events on their own account
 * plus still-open tasks due today. Missing calendar account still yields tasks.
 */
export const useTodayAgenda = (
  tasks: Task[],
): {
  items: AgendaItem[];
  isPending: boolean;
  error: unknown;
  refetch: () => void;
} => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const calendarApi = useCalendarApi();
  const { data: identity, isPending: identityPending } = useGetIdentity();

  const accounts = useQuery({
    queryKey: ["home", "calendar-accounts"],
    queryFn: () => calendarApi.listAccounts(),
    retry: false,
  });

  // Stay null while identity is unresolved so we do not pick the wrong mailbox.
  const accountId = identityPending
    ? null
    : ownAccountId(accounts.data, identity?.id);

  const appointments = useQuery({
    queryKey: ["home", "agenda-appointments", accountId],
    queryFn: () => appointmentsApi.list(accountId!),
    enabled: accountId !== null,
    retry: false,
  });

  const isPending =
    identityPending ||
    accounts.isPending ||
    (accountId !== null && appointments.isPending);

  const error = accounts.error ?? appointments.error;

  const items = useMemo(
    () => todayAgendaItems(appointments.data ?? [], tasks, Date.now(), zone),
    [appointments.data, tasks, zone],
  );

  const refetch = () => {
    void accounts.refetch();
    void appointments.refetch();
  };

  return { items, isPending, error, refetch };
};
