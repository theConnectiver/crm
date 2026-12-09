import { useState } from "react";
import { Link } from "react-router";
import { useTranslate } from "ra-core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Chip, Chips } from "@/components/ui/segmented";
import { DateTimeField } from "@/components/ui/date-time-field";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { IconAction } from "../../misc/IconAction";
import { HUB_CONVERSATIONS_KEY } from "../events/useHubEvents";
import {
  createConversationsApi,
  type ConversationRow,
  type SnoozePreset,
} from "./conversationsApi";

const PRESETS: SnoozePreset[] = [
  "later_today",
  "tomorrow",
  "weekend",
  "next_week",
];

const api = createConversationsApi();

const when = (ms: number): string =>
  new Date(ms).toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const SnoozeMenu = ({
  row,
  onChoose,
}: {
  row: ConversationRow;
  onChoose: (choice: { preset: SnoozePreset } | { until: number }) => void;
}) => {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState<string | null>(null);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <IconAction
            action="snooze"
            label={translate("crm.hub.conversations.snooze", {
              name: row.displayName,
            })}
          />
        }
      />
      <PopoverContent
        align="end"
        aria-label={translate("crm.hub.conversations.snooze_until")}
      >
        <p className="text-sm font-medium">
          {translate("crm.hub.conversations.snooze_until")}
        </p>
        <Chips>
          {PRESETS.map((preset) => (
            <Chip
              key={preset}
              onClick={() => {
                setOpen(false);
                onChoose({ preset });
              }}
            >
              {translate(`crm.hub.conversations.preset.${preset}`)}
            </Chip>
          ))}
        </Chips>
        <DateTimeField
          aria-label={translate("crm.hub.conversations.custom_date")}
          value={custom}
          onChange={(value) => {
            setCustom(value);
            const until = value ? Date.parse(value) : NaN;
            if (Number.isFinite(until) && until > Date.now()) {
              setOpen(false);
              onChoose({ until });
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
};

const Row = ({
  row,
  asleep,
  onChange,
}: {
  row: ConversationRow;
  asleep: boolean;
  onChange: (run: () => Promise<void>) => void;
}) => {
  const translate = useTranslate();
  const name = row.displayName;
  const body = (
    <>
      <div className="flex min-w-0 items-baseline justify-between gap-3">
        <span className="truncate font-medium">{name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {asleep && row.snoozedUntil !== null
            ? translate("crm.hub.conversations.back_at", {
                date: when(row.snoozedUntil),
              })
            : when(row.lastAt)}
        </span>
      </div>
      <div className="truncate text-sm text-muted-foreground">
        {row.lastSubject}
      </div>
    </>
  );
  return (
    <li
      data-pinned={row.pinned}
      className="flex min-h-14 items-center gap-2 border-b border-border/60 px-3 py-2"
    >
      {row.contactId !== null ? (
        <Link
          to={`/contacts/${row.contactId}?from=/conversations`}
          className="min-w-0 flex-1 max-md:min-h-11"
        >
          {body}
        </Link>
      ) : (
        <div className="min-w-0 flex-1">{body}</div>
      )}
      {row.unreadCount > 0 ? (
        <span
          className="rounded-full bg-brand-soft px-2 text-xs text-brand-strong"
          aria-label={translate("crm.hub.conversations.unread", {
            smart_count: row.unreadCount,
          })}
        >
          {row.unreadCount}
        </span>
      ) : null}
      <IconAction
        action={row.pinned ? "unpin" : "pin"}
        filled={row.pinned}
        label={translate(
          row.pinned
            ? "crm.hub.conversations.unpin"
            : "crm.hub.conversations.pin",
          { name },
        )}
        onClick={() =>
          onChange(() => (row.pinned ? api.unpin(row.key) : api.pin(row.key)))
        }
      />
      {asleep ? (
        <IconAction
          action="wake"
          label={translate("crm.hub.conversations.wake", { name })}
          onClick={() => onChange(() => api.wake(row.key))}
        />
      ) : (
        <SnoozeMenu
          row={row}
          onChoose={(choice) => onChange(() => api.snooze(row.key, choice))}
        />
      )}
    </li>
  );
};

/** The caller's conversations: pinned on top, snoozed ones on their own view. */
export const ConversationList = () => {
  const translate = useTranslate();
  const queryClient = useQueryClient();
  const [snoozed, setSnoozed] = useState(false);
  const { data, isPending, isError } = useQuery({
    queryKey: [...HUB_CONVERSATIONS_KEY, "list", snoozed],
    queryFn: () => api.list(snoozed),
  });
  const change = useMutation({
    mutationFn: (run: () => Promise<void>) => run(),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: HUB_CONVERSATIONS_KEY }),
  });
  return (
    <section
      aria-label={translate("crm.hub.conversations.title")}
      className="mx-auto flex max-w-2xl flex-col gap-3"
    >
      <h1 className="text-xl font-semibold tracking-tight">
        {translate("crm.hub.conversations.title")}
      </h1>
      <Chips>
        <Chip selected={!snoozed} onClick={() => setSnoozed(false)}>
          {translate("crm.hub.conversations.tab_active")}
        </Chip>
        <Chip selected={snoozed} onClick={() => setSnoozed(true)}>
          {translate("crm.hub.conversations.tab_snoozed")}
        </Chip>
      </Chips>
      {isPending ? (
        <p className="text-sm text-muted-foreground">
          {translate("crm.hub.conversations.loading")}
        </p>
      ) : isError ? (
        <p role="alert" className="text-sm text-destructive">
          {translate("crm.hub.conversations.error")}
        </p>
      ) : data.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {translate(
            snoozed
              ? "crm.hub.conversations.empty_snoozed"
              : "crm.hub.conversations.empty",
          )}
        </p>
      ) : (
        <ul className="rounded-2xl border border-border/60 bg-background">
          {data.map((row) => (
            <Row
              key={row.key}
              row={row}
              asleep={snoozed}
              onChange={(run) => change.mutate(run)}
            />
          ))}
        </ul>
      )}
    </section>
  );
};
