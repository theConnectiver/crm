import { useTranslate } from "ra-core";
import { useQuery } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

import { targetOf, type OpenTarget } from "./overviewTarget";
import { useServerApi, type TodoItem } from "./serverApi";
import { ErrorLine, Section } from "./serverUi";
import { KEYS, useAllAliases, useDomains } from "./useServerData";
import { IconAction } from "../misc/IconAction";

const SERVICES = [
  ["smtp_in", "smtp_in_port"],
  ["submission", "submission_port"],
  ["imap", "imap_port"],
  ["jmap", "jmap_port"],
  ["sieve", "sieve_port"],
] as const;

/** One tile: the count, or a skeleton of the same height while it loads. */
const Stat = ({
  label,
  value,
}: {
  label: string;
  value: number | undefined;
}) => (
  <div className="flex flex-col gap-1 border-t pt-3">
    <span className="text-xs text-muted-foreground">{label}</span>
    {value === undefined ? (
      <Skeleton aria-hidden="true" className="h-8 w-14" />
    ) : (
      <strong className="text-2xl font-semibold">{value}</strong>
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
          label={translate("crm.server.overview.domains")}
          value={domains.data?.length}
        />
        <Stat
          label={translate("crm.server.overview.accounts")}
          value={accounts?.length}
        />
        <Stat
          label={translate("crm.server.overview.aliases")}
          value={accounts ? aliases.length : undefined}
        />
        <Stat
          label={translate("crm.server.overview.queued")}
          value={queue.data?.total}
        />
      </div>
      <div className="flex flex-wrap items-start gap-x-12 gap-y-8">
        <Section
          id="overview-services"
          title={translate("crm.server.overview.services_title")}
          note={translate("crm.server.overview.services_note")}
        >
          <ul className="min-w-[260px]">
            {SERVICES.map(([name, port]) => (
              <li
                key={name}
                className="flex items-baseline justify-between gap-4 border-b py-2.5 text-sm"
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
          <ul className="min-w-[260px]">
            {todo.data?.items.map((item) => (
              <li
                key={`${item.kind}-${item.subjectId}`}
                className="flex items-center justify-between gap-3 border-b py-2.5 text-sm"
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
            <p className="text-[13px] text-muted-foreground">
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
