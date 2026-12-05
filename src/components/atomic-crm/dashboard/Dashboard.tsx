import { useTranslate } from "ra-core";

import { DayGroupedActivity } from "./DayGroupedActivity";
import { NextTasks } from "./NextTasks";
import { SummaryCards } from "./SummaryCards";
import type { HomeMailApi } from "./useHomeCounts";

/**
 * The start page: four summary cards, the user's next tasks and the latest
 * activity by day. `mailApi` is only for tests; the route renders it bare.
 */
export const DashboardView = ({ mailApi }: { mailApi?: HomeMailApi }) => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col gap-6 max-w-[1100px]">
      <h1 className="text-[22px] font-semibold">
        {translate("crm.shell.home")}
      </h1>

      <SummaryCards mailApi={mailApi} />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section aria-labelledby="home-tasks" className="flex flex-col gap-3">
          <h2 id="home-tasks" className="text-base font-semibold">
            {translate("crm.home.next_tasks")}
          </h2>
          <NextTasks />
        </section>
        <section
          aria-labelledby="home-activity"
          // Links inside the activity sentences belong to another module: on a
          // phone they get a 44 px touch target from here. Initials in the
          // 20 px avatars are 12 px, never below 11.5.
          className="flex flex-col gap-3 max-md:[&_a]:-mx-3 max-md:[&_a]:px-3 max-md:[&_a]:py-3.5 [&_[data-slot=avatar-fallback]]:text-xs"
        >
          <h2 id="home-activity" className="text-base font-semibold">
            {translate("crm.home.latest_activity")}
          </h2>
          <DayGroupedActivity />
        </section>
      </div>
    </div>
  );
};

export const Dashboard = () => <DashboardView />;
