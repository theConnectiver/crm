import { CalendarDays, Inbox, ListTodo } from "lucide-react";
import { useGetMany, useTranslate } from "ra-core";
import { useId, useMemo, useState } from "react";
import { Link } from "react-router";
import { startOfToday } from "date-fns";

import { IconActionLink } from "../misc/IconAction";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { LoadingState } from "../misc/LoadingState";
import type { Contact, Task } from "../types";
import { CockpitAgenda } from "./CockpitAgenda";
import { useTodayAgenda } from "./useTodayAgenda";
import { CockpitDeals } from "./CockpitDeals";
import { useDealsToAct } from "./useDealsToAct";
import { CockpitTaskRow, type CockpitGroup } from "./CockpitTaskRow";
import { splitCockpitTasks } from "./cockpitTasks";
import { WelcomePanel } from "./WelcomePanel";
import {
  defaultMailApi,
  useHasOpenTasks,
  useOpenTasks,
  useTodayEvents,
  useUnreadMail,
  type HomeMailApi,
} from "./useHomeCounts";

const SURFACE =
  "flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5 shadow-xs max-md:p-4";
const COUNT_LINK =
  "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm outline-0 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const TaskGroup = ({
  heading,
  group,
  tasks,
  total,
  contacts,
  onAnnounce,
}: {
  heading: string;
  group: CockpitGroup;
  tasks: Task[];
  /** True count from the server; the loaded tasks are capped. */
  total: number;
  contacts: Contact[] | undefined;
  onAnnounce: (message: string) => void;
}) => {
  const headingId = useId();
  const translate = useTranslate();
  if (tasks.length === 0 && total === 0) return null;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1">
      <h3
        id={headingId}
        className="px-3 text-sm font-medium text-muted-foreground"
      >
        {heading} ({Math.max(total, tasks.length)})
      </h3>
      <ul className="flex flex-col">
        {tasks.map((task) => (
          <CockpitTaskRow
            key={task.id}
            task={task}
            group={group}
            contact={contacts?.find((c) => c.id === task.contact_id)}
            onAnnounce={onAnnounce}
          />
        ))}
      </ul>
      {total > tasks.length ? (
        <Link to="/tasks" className="px-3 text-sm underline">
          {translate("crm.home.cockpit.view_all")}
        </Link>
      ) : null}
    </section>
  );
};

/**
 * "À faire maintenant": the first screen of the app. Overdue and today's tasks
 * with their actions, then today's appointments and the mail to handle. Each
 * resource is loaded once on open; the tasks' contacts are fetched in one call.
 */
export const Cockpit = ({
  mailApi = defaultMailApi,
}: {
  mailApi?: HomeMailApi;
}) => {
  const translate = useTranslate();
  const open = useOpenTasks();
  const dealsToAct = useDealsToAct(startOfToday().toISOString());
  const anyTask = useHasOpenTasks();
  const events = useTodayEvents();
  const mail = useUnreadMail(mailApi);
  const [announcement, setAnnouncement] = useState("");
  const { overdue, today } = useMemo(
    () => splitCockpitTasks(open.tasks),
    [open.tasks],
  );
  const shown = [...overdue, ...today];
  const agenda = useTodayAgenda(open.tasks);
  const contactIds = [
    ...new Set([
      ...shown.map((task) => task.contact_id),
      ...agenda.items.map((item) => item.contactId),
    ]),
  ].filter((id) => id != null);
  const { data: contacts } = useGetMany<Contact>(
    "contacts",
    { ids: contactIds },
    { enabled: contactIds.length > 0 },
  );

  if (open.error != null) {
    return (
      <section aria-labelledby="home-cockpit" className={SURFACE}>
        <h2 id="home-cockpit" className="text-lg font-semibold">
          {translate("crm.home.cockpit.title")}
        </h2>
        <ErrorState error={open.error} onRetry={open.refetch} />
      </section>
    );
  }
  if (open.isPending) {
    return <LoadingState height={240} />;
  }
  const isEmptyAccount =
    !anyTask.isPending &&
    !anyTask.has &&
    !dealsToAct.isPending &&
    dealsToAct.deals.length === 0 &&
    !events.isPending &&
    events.count === 0 &&
    !mail.isPending &&
    mail.count === 0;

  return (
    <section
      aria-labelledby="home-cockpit"
      data-testid="home-cockpit"
      className={SURFACE}
    >
      <h2 id="home-cockpit" className="text-lg font-semibold">
        {translate("crm.home.cockpit.title")}
      </h2>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {shown.length === 0 &&
      dealsToAct.deals.length === 0 &&
      !isEmptyAccount ? (
        <EmptyState
          icon={ListTodo}
          headingLevel={3}
          title={translate("crm.home.cockpit.empty_title")}
          hint={translate("crm.home.cockpit.empty_hint")}
          actionNode={
            <IconActionLink
              action="viewAllTasks"
              variant="outline"
              label={translate("crm.home.cockpit.empty_action")}
              to="/tasks"
            />
          }
        />
      ) : null}
      <TaskGroup
        heading={translate("crm.home.cockpit.overdue")}
        group="overdue"
        tasks={overdue}
        total={open.isComplete ? overdue.length : open.overdueTotal}
        contacts={contacts}
        onAnnounce={setAnnouncement}
      />
      <TaskGroup
        heading={translate("crm.home.cockpit.today")}
        group="today"
        tasks={today}
        total={open.isComplete ? today.length : open.todayTotal}
        contacts={contacts}
        onAnnounce={setAnnouncement}
      />
      <CockpitAgenda agenda={agenda} contacts={contacts ?? []} />
      {dealsToAct.error != null ? (
        <ErrorState error={dealsToAct.error} onRetry={dealsToAct.refetch} />
      ) : (
        <CockpitDeals items={dealsToAct.deals} total={dealsToAct.total} />
      )}
      {isEmptyAccount ? <WelcomePanel /> : null}
      <ul className="flex flex-col gap-1 border-t border-border/60 pt-3 sm:flex-row sm:gap-4">
        <li className="sm:flex-1">
          <Link to={`/calendar?date=${events.today}`} className={COUNT_LINK}>
            <CalendarDays
              aria-hidden="true"
              className="size-4 text-brand-strong"
            />
            <span>{translate("crm.home.cockpit.appointments")}</span>
            <span className="ml-auto font-medium tabular-nums">
              {events.count}
            </span>
          </Link>
        </li>
        <li className="sm:flex-1">
          <Link to="/mail" className={COUNT_LINK}>
            <Inbox aria-hidden="true" className="size-4 text-brand-strong" />
            <span>{translate("crm.home.cockpit.mail")}</span>
            <span className="ml-auto font-medium tabular-nums">
              {mail.count}
            </span>
          </Link>
        </li>
      </ul>
    </section>
  );
};
