import { useTranslate } from "ra-core";
import { useQuery } from "@tanstack/react-query";
import {
  AtSign,
  CircleCheck,
  Globe,
  Inbox,
  Users,
  type LucideIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

import { targetOf, type OpenTarget } from "./overviewTarget";
import { useServerApi, type TodoItem } from "./serverApi";
import { ErrorLine, Section, TILE } from "./serverUi";
import { cn } from "@/lib/utils";
import { KEYS, useAllAliases, useDomains } from "./useServerData";
import { IconAction } from "../misc/IconAction";

const SERVICES = [
  ["smtp_in", "smtp_in_port"],
  ["submission", "submission_port"],
  ["imap", "imap_port"],
  ["jmap", "jmap_port"],
  ["sieve", "sieve_port"],
] as const;

/** One KPI tile: icon chip, label, the figure, or a skeleton of the same height while it loads. */
const Stat = ({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: number | undefined;
}) => (
  <div
    className={cn(
      TILE,
      "flex flex-col gap-3 p-5 max-md:gap-2 max-md:p-4 motion-safe:hover:-translate-y-0.5 motion-safe:hover:shadow-md motion-safe:transition-[transform,box-shadow]",
    )}
  >
    <span className="flex items-center gap-3 text-sm font-medium text-muted-foreground">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-strong">
        <Icon aria-hidden="true" className="size-[18px]" />
      </span>
      {label}
    </span>
    {value === undefined ? (
      <Skeleton aria-hidden="true" className="h-8 w-14" />
    ) : (
      <strong className="text-[32px] leading-none font-semibold tracking-tight tabular-nums">
        {value}
      </strong>
    )}
  </div>
);

/** Counts, the services the server opens, and what needs the super-admin's attention. */
export const OverviewTab = ({
  onOpen,
}: {
  onOpen: (target: OpenTarget) => void;
}) => {
  const translate = useTranslate();
  const api = useServerApi();
  const domains = useDomains();
  const { accounts, aliases, error: aliasError } = useAllAliases();
  const queue = useQuery({ queryKey: KEYS.queue, queryFn: () => api.queue() });
  const todo = useQuery({ queryKey: KEYS.todo, queryFn: api.todo });
  const text = (item: TodoItem) =>
    translate(`crm.server.overview.todo_${item.kind.replaceAll("-", "_")}`, {
      label: item.label,
    });
  return (
    <div className="flex flex-col gap-8">
      <ErrorLine
        error={domains.error ?? aliasError ?? queue.error ?? todo.error}
      />
      <div
        data-slot="overview-stats"
        className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4"
      >
        <Stat
          icon={Globe}
          label={translate("crm.server.overview.domains")}
          value={domains.data?.length}
        />
        <Stat
          icon={Users}
          label={translate("crm.server.overview.accounts")}
          value={accounts?.length}
        />
        <Stat
          icon={AtSign}
          label={translate("crm.server.overview.aliases")}
          value={accounts ? aliases.length : undefined}
        />
        <Stat
          icon={Inbox}
          label={translate("crm.server.overview.queued")}
          value={queue.data?.total}
        />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section
          id="overview-services"
          title={translate("crm.server.overview.services_title")}
          note={translate("crm.server.overview.services_note")}
        >
          <ul>
            {SERVICES.map(([name, port]) => (
              <li
                key={name}
                className="flex min-h-11 items-center justify-between gap-4 border-b py-2.5 text-sm last:border-b-0"
              >
                <strong className="font-medium">
                  {translate(`crm.server.services.${name}`)}
                </strong>
                <span className="text-xs text-muted-foreground">
                  {translate(`crm.server.services.${port}`)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
        <Section
          id="overview-todo"
          title={translate("crm.server.overview.todo_title")}
        >
          <ul>
            {todo.data?.items.map((item) => (
              <li
                key={`${item.kind}-${item.subjectId}`}
                className="flex min-h-11 items-center justify-between gap-3 border-b py-2.5 text-sm last:border-b-0 hover:bg-muted/50"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Badge
                    variant={item.severity === "error" ? "error" : "warning"}
                  >
                    {item.kind.startsWith("queue")
                      ? translate("crm.server.tabs.queue")
                      : translate("crm.server.tabs.domains")}
                  </Badge>
                  <span className="min-w-0 break-words">{text(item)}</span>
                </span>
                <IconAction
                  action="open"
                  variant="outline"
                  label={translate("crm.server.overview.open_named", {
                    text: text(item),
                  })}
                  type="button"
                  onClick={() => onOpen(targetOf(item))}
                />
              </li>
            ))}
          </ul>
          {todo.data?.items.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <CircleCheck aria-hidden="true" className="size-4 text-ok" />
              {translate("crm.server.overview.todo_empty")}
            </p>
          ) : null}
          {todo.data?.partial ? (
            <p className="text-xs text-muted-foreground">
              {translate("crm.server.overview.todo_partial")}
            </p>
          ) : null}
        </Section>
      </div>
    </div>
  );
};
