import { useGetIdentity, useLocale, useTranslate } from "ra-core";

import { accountIdentity } from "../layout/accountIdentity";
import { IconAction } from "../misc/IconAction";
import { DashboardGrid, type WidgetDef } from "./DashboardGrid";
import { DayGroupedActivity } from "./DayGroupedActivity";
import { AgendaWidget, PipelineWidget, UnreadMailWidget } from "./HomeWidgets";
import { useDashboardLayout } from "./useDashboardLayout";
import { NextTasks } from "./NextTasks";
import { SummaryCards } from "./SummaryCards";
import type { HomeMailApi } from "./useHomeCounts";

const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The start page: a greeting with today's date, four summary tiles, then a masonry
 * of resizable widgets (tasks, agenda, mail, pipeline, activity). An empty account
 * gets a welcome panel under the tiles. `mailApi` is only for tests.
 */
export const DashboardView = ({ mailApi }: { mailApi?: HomeMailApi }) => {
  const translate = useTranslate();
  const { data: identity } = useGetIdentity();
  const firstName = accountIdentity(identity).name.split(" ")[0] || undefined;
  const locale = useLocale();
  const layout = useDashboardLayout();
  const widgets: WidgetDef[] = [
    {
      id: "tasks",
      title: translate("crm.home.next_tasks"),
      content: <NextTasks />,
    },
    {
      id: "agenda",
      title: translate("crm.home.agenda"),
      content: <AgendaWidget />,
    },
    {
      id: "mail",
      title: translate("crm.home.unread_mail"),
      content: <UnreadMailWidget mailApi={mailApi} />,
    },
    {
      id: "pipeline",
      title: translate("crm.home.pipeline"),
      content: <PipelineWidget />,
    },
    {
      id: "activity",
      title: translate("crm.home.latest_activity"),
      // Links inside the activity sentences belong to another module: on a
      // phone they get a 44 px touch target from here. Initials in the 20 px
      // avatars are 12 px, never below 11.5.
      className:
        "max-md:[&_a]:inline-block max-md:[&_a]:min-h-11 max-md:[&_a]:min-w-11 max-md:[&_a]:py-3 [&_[data-slot=avatar-fallback]]:text-xs",
      content: <DayGroupedActivity />,
    },
  ];
  const today = capitalize(
    new Intl.DateTimeFormat(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date()),
  );
  return (
    <div className="flex flex-col gap-8">
      <header className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-sm font-medium tracking-wide text-muted-foreground uppercase">
            {translate("crm.shell.home")}
          </h1>
          <p className="font-display text-3xl text-balance max-md:text-2xl">
            {firstName
              ? translate("crm.home.greeting", { name: firstName })
              : translate("crm.home.greeting_anonymous")}
          </p>
          <p className="text-base text-muted-foreground">{today}</p>
        </div>
        <IconAction
          action="resetLayout"
          label={translate("crm.home.reset_layout")}
          onClick={layout.reset}
        />
      </header>

      <SummaryCards mailApi={mailApi} />

      <DashboardGrid
        widgets={widgets}
        layout={layout.layout}
        onSize={layout.setSize}
        onMove={layout.move}
      />
    </div>
  );
};

export const Dashboard = () => <DashboardView />;
