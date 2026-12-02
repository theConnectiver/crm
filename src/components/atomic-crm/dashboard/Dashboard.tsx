import type { ComponentType } from "react";
import { useGetList, useTranslate } from "ra-core";
import { Link } from "react-router";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ActivityLog } from "../activity/ActivityLog";
import { NAV_ITEMS } from "../layout/navModel";
import { useTouchTip } from "../misc/IconAction";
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

/**
 * One shortcut: an icon link whose name is the tooltip (hover, keyboard focus)
 * and, on a touch screen, the long press of `IconAction`. The long press that
 * shows the name does not follow the link.
 */
const ShortcutLink = ({
  to,
  label,
  icon: Icon,
}: {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}) => {
  const tip = useTouchTip();
  return (
    <Tooltip open={tip.open} onOpenChange={tip.onOpenChange}>
      <TooltipTrigger
        render={
          <Link
            to={to}
            aria-label={label}
            className="flex size-11 items-center justify-center rounded-md hover:bg-muted outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            {...tip.handlers}
            onClick={(event) => {
              if (tip.consumed()) event.preventDefault();
            }}
          />
        }
      >
        <Icon className="size-5" />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
};

/** The start page: the user's next tasks, the latest activity and shortcuts (icons, the name as tooltip). */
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
        className="flex flex-wrap gap-2"
      >
        {shortcuts.map(({ id, to, labelKey, icon }) => (
          <ShortcutLink
            key={id}
            to={to}
            label={translate(labelKey)}
            icon={icon}
          />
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
          // phone they get a 44 px touch target from here. Initials in the
          // 20 px avatars are 12 px, never below 11.5.
          className="flex flex-col gap-3 max-md:[&_a]:-mx-3 max-md:[&_a]:px-3 max-md:[&_a]:py-3.5 [&_[data-slot=avatar-fallback]]:text-xs"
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
