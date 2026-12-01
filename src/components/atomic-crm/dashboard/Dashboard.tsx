import { useGetList, useTranslate } from "ra-core";
import { Link } from "react-router";

import { ActivityLog } from "../activity/ActivityLog";
import { NAV_ITEMS } from "../layout/navModel";
import { NextTasks } from "./NextTasks";

// The shortcuts are sidebar entries (same routes, same labels); the entries
// that need the super-admin are left out of a start page.
const SHORTCUT_IDS = [
  "mail",
  "calendar",
  "address_book",
  "tasks",
  "companies",
  "deals",
];

const shortcuts = NAV_ITEMS.filter((entry) => SHORTCUT_IDS.includes(entry.id));

/** The start page: the user's next tasks, the latest activity and shortcuts. */
export const Dashboard = () => {
  const translate = useTranslate();
  const { total: activityTotal, isPending: activityPending } = useGetList(
    "activity_log",
    { pagination: { page: 1, perPage: 1 } },
  );
  return (
    <div className="flex flex-col gap-6 max-w-[1100px]">
      <h1 className="text-[22px] font-semibold">
        {translate("crm.shell.home")}
      </h1>

      <nav
        aria-label={translate("crm.home.shortcuts")}
        data-testid="home-shortcuts"
        className="flex flex-wrap gap-2 rounded-md outline-0 focus-within:outline-2 focus-within:outline-ring"
      >
        {shortcuts.map(({ id, to, labelKey, icon: Icon }) => (
          <Link
            key={id}
            to={to}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-muted outline-0 focus-visible:outline-0 max-md:min-h-11"
          >
            <Icon className="h-4 w-4 text-muted-foreground" />
            {translate(labelKey)}
          </Link>
        ))}
      </nav>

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
          // phone the text ones get a 44 px touch target from here (the avatar links
          // are left to that module).
          className="flex flex-col gap-3 max-md:[&_a:not(:has([data-slot=avatar]))]:-mx-3 max-md:[&_a:not(:has([data-slot=avatar]))]:px-3 max-md:[&_a:not(:has([data-slot=avatar]))]:py-3.5"
        >
          <h2 id="home-activity" className="text-base font-semibold">
            {translate("crm.home.latest_activity")}
          </h2>
          {activityPending ? null : activityTotal ? (
            <ActivityLog pageSize={10} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {translate("crm.home.no_activity")}
            </p>
          )}
        </section>
      </div>
    </div>
  );
};
