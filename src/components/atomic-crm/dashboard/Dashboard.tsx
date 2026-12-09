import { useGetIdentity, useTranslate } from "ra-core";

import { accountIdentity } from "../layout/accountIdentity";
import { DayGroupedActivity } from "./DayGroupedActivity";
import { NextTasks } from "./NextTasks";
import { SummaryCards } from "./SummaryCards";
import type { HomeMailApi } from "./useHomeCounts";

const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The start page: a greeting with today's date, four summary tiles, then the
 * user's next tasks and the latest activity side by side. An empty account
 * gets a welcome panel under the tiles. `mailApi` is only for tests.
 */
export const DashboardView = ({ mailApi }: { mailApi?: HomeMailApi }) => {
  const translate = useTranslate();
  const { data: identity } = useGetIdentity();
  const firstName = accountIdentity(identity).name.split(" ")[0] || undefined;
  const today = capitalize(
    new Intl.DateTimeFormat("fr-FR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date()),
  );
  return (
    <div className="flex flex-col gap-8 max-w-[1280px] lg:min-h-[calc(100dvh-8rem)]">
      <header className="flex flex-col gap-1">
        <h1 className="text-sm font-medium tracking-wide text-muted-foreground uppercase">
          {translate("crm.shell.home")}
        </h1>
        <p className="font-display text-3xl text-balance max-md:text-2xl">
          {firstName
            ? translate("crm.home.greeting", { name: firstName })
            : translate("crm.home.greeting_anonymous")}
        </p>
        <p className="text-base text-muted-foreground">{today}</p>
      </header>

      <SummaryCards mailApi={mailApi} />

      <div className="grid flex-1 grid-cols-1 gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="home-tasks"
          className="flex flex-col gap-3 self-start rounded-2xl border border-border/60 bg-card p-5 shadow-xs"
        >
          <h2 id="home-tasks" className="text-lg font-semibold">
            {translate("crm.home.next_tasks")}
          </h2>
          <NextTasks />
        </section>
        <section
          aria-labelledby="home-activity"
          // Links inside the activity sentences belong to another module: on a
          // phone they get a 44 px touch target from here. Initials in the
          // 20 px avatars are 12 px, never below 11.5.
          className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5 shadow-xs max-md:[&_a]:inline-block max-md:[&_a]:min-h-11 max-md:[&_a]:min-w-11 max-md:[&_a]:py-3 [&_[data-slot=avatar-fallback]]:text-xs"
        >
          <h2 id="home-activity" className="text-lg font-semibold">
            {translate("crm.home.latest_activity")}
          </h2>
          <DayGroupedActivity />
        </section>
      </div>
    </div>
  );
};

export const Dashboard = () => <DashboardView />;
