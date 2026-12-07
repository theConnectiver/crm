import { CalendarDays, DollarSign, Inbox, ListTodo } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useTranslate } from "ra-core";
import { Link } from "react-router";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatDealAmount } from "../deals/dealUtils";
import { useDealMoney } from "../deals/useDealPipeline";
import { ErrorState } from "../misc/ErrorState";
import { WelcomePanel } from "./WelcomePanel";
import {
  defaultMailApi,
  useOpenDeals,
  useOverdueTasks,
  useTodayEvents,
  useUnreadMail,
  type HomeMailApi,
  type Tally,
} from "./useHomeCounts";

// One surface: a single 1 px border, no background of its own, nothing boxed
// inside it. The empty and error states bring their own tall padding; inside a
// card they are shortened.
const SURFACE =
  "flex min-h-11 flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5 shadow-xs max-md:gap-2 max-md:p-4 [&_[data-slot=empty-state]]:items-start [&_[data-slot=empty-state]]:p-0 [&_[data-slot=empty-state]]:text-left [&_[data-slot=empty-icon]]:hidden [&_[data-slot=empty-state]_p]:text-sm [&_[data-slot=empty-state]_p]:font-normal [&_[data-slot=empty-state]_p]:text-muted-foreground [&_[role=alert]]:py-4";
const LINK =
  "outline-0 transition-[box-shadow,transform] motion-safe:hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

type CardProps = {
  id: string;
  label: string;
  emptyTitle: string;
  hint: string;
  icon: LucideIcon;
  to: string;
  tally: Tally;
  money?: boolean;
};

const CardHeading = ({
  icon: Icon,
  label,
}: {
  icon: LucideIcon;
  label: string;
}) => (
  <span className="flex items-center gap-3 text-sm font-medium text-muted-foreground">
    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-strong">
      <Icon aria-hidden="true" className="size-[18px]" />
    </span>
    {label}
  </span>
);

const SummaryCard = ({
  id,
  label,
  emptyTitle,
  hint,
  icon,
  to,
  tally,
  money = false,
}: CardProps) => {
  const { currency, locale } = useDealMoney();
  const testId = `home-card-${id}`;
  if (tally.isPending) {
    return (
      <div data-testid={testId} aria-busy="true" className={SURFACE}>
        <CardHeading icon={icon} label={label} />
        <Skeleton className="h-8 w-16" />
      </div>
    );
  }
  if (tally.error != null) {
    return (
      <div data-testid={testId} className={SURFACE}>
        <CardHeading icon={icon} label={label} />
        <ErrorState error={tally.error} onRetry={tally.refetch} />
      </div>
    );
  }
  return (
    <Link to={to} data-testid={testId} className={cn(SURFACE, LINK)}>
      <div className="flex items-center justify-between gap-3 md:flex-col md:items-start md:justify-start">
        <CardHeading icon={icon} label={label} />
        <span
          className={cn(
            "text-3xl font-semibold tabular-nums max-md:text-2xl",
            tally.count === 0 && "text-muted-foreground",
          )}
        >
          {tally.count}
        </span>
      </div>
      <span className="text-sm text-muted-foreground">
        {tally.count === 0
          ? emptyTitle
          : money
            ? formatDealAmount(tally.amount, currency, locale)
            : hint}
      </span>
    </Link>
  );
};

/**
 * The four counts at the top of the start page. Each number is the answer of
 * the API the matching screen reads; the card opens that screen. 4 columns from
 * 1280 px, 2 from 768 px, 1 below.
 */
export const SummaryCards = ({
  mailApi = defaultMailApi,
}: {
  mailApi?: HomeMailApi;
}) => {
  const translate = useTranslate();
  const mail = useUnreadMail(mailApi);
  const events = useTodayEvents();
  const tasks = useOverdueTasks();
  const deals = useOpenDeals();
  const isEmptyAccount = [mail, events, tasks, deals].every(
    (tally) => !tally.isPending && tally.error == null && tally.count === 0,
  );
  return (
    <>
      <section
        aria-label={translate("crm.home.summary")}
        data-testid="home-summary"
        className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4"
      >
        <SummaryCard
          id="mail"
          label={translate("crm.home.cards.mail")}
          emptyTitle={translate("crm.home.cards.mail_empty")}
          hint={translate("crm.home.cards.mail_hint")}
          icon={Inbox}
          to="/mail"
          tally={mail}
        />
        <SummaryCard
          id="events"
          label={translate("crm.home.cards.events")}
          emptyTitle={translate("crm.home.cards.events_empty")}
          hint={translate("crm.home.cards.events_hint")}
          icon={CalendarDays}
          to={`/calendar?date=${events.today}`}
          tally={events}
        />
        <SummaryCard
          id="tasks"
          label={translate("crm.home.cards.tasks")}
          emptyTitle={translate("crm.home.cards.tasks_empty")}
          hint={translate("crm.home.cards.tasks_hint")}
          icon={ListTodo}
          to="/tasks"
          tally={tasks}
        />
        <SummaryCard
          id="deals"
          label={translate("crm.home.cards.deals")}
          emptyTitle={translate("crm.home.cards.deals_empty")}
          hint={translate("crm.home.cards.deals_hint")}
          icon={DollarSign}
          to="/deals"
          tally={deals}
          money
        />
      </section>
      {isEmptyAccount ? <WelcomePanel /> : null}
    </>
  );
};
