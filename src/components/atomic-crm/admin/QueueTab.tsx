import { useTranslate } from "ra-core";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { useServerApi, type QueueItem, type QueueState } from "./serverApi";
import { formatDateTime } from "./serverFormat";
import { ErrorLine, STACKED_TABLE, TextField, SelectField } from "./serverUi";
import { KEYS } from "./useServerData";

const BADGE = {
  scheduled: "outline",
  failing: "warning",
  failed: "error",
} as const;

/** Why a message is in this state, from the first recipient that explains it. */
const reasonOf = (item: QueueItem): string => {
  const bad = item.recipients.find((r) => r.error);
  const reason = bad?.error?.message ?? bad?.error?.type;
  return reason ?? "";
};

const QueueRow = ({ item }: { item: QueueItem }) => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEYS.queue });
  // R14: Stalwart has no "send now"; this moves the next attempt date to now.
  const advance = useMutation({
    mutationFn: () => api.advanceQueueRetry(item.id),
    onSuccess: refresh,
  });
  // No confirmation step: the server audits the deletion with the envelope first.
  const remove = useMutation({
    mutationFn: () => api.deleteQueued(item.id),
    onSuccess: refresh,
  });
  const reason = reasonOf(item) || translate("crm.server.queue.unknown_reason");
  const why =
    item.state === "scheduled"
      ? translate("crm.server.queue.why_scheduled", {
          date: formatDateTime(item.nextRetry ?? item.createdAt),
        })
      : item.state === "failing"
        ? translate("crm.server.queue.why_failing", { reason })
        : translate("crm.server.queue.why_failed", { reason });
  const tries = Math.max(0, ...item.recipients.map((r) => r.retryCount));
  return (
    <TableRow>
      <TableCell
        data-label={translate("crm.server.queue.id")}
        className="align-top font-mono text-[12.5px]"
      >
        {item.id}
      </TableCell>
      <TableCell
        data-label={translate("crm.server.queue.from")}
        className="align-top font-mono text-[12.5px]"
      >
        {item.returnPath}
      </TableCell>
      <TableCell
        data-label={translate("crm.server.queue.to")}
        className="align-top font-mono text-[12.5px] whitespace-normal"
      >
        {item.recipients.map((r) => r.address).join(", ")}
      </TableCell>
      <TableCell
        data-label={translate("crm.server.queue.state")}
        className="align-top whitespace-normal"
      >
        <Badge variant={BADGE[item.state]}>
          {translate(`crm.server.queue.${item.state}`)}
        </Badge>
        <br />
        <span className="text-xs text-muted-foreground">{why}</span>
        <ErrorLine error={advance.error ?? remove.error} />
      </TableCell>
      <TableCell
        data-label={translate("crm.server.queue.tries")}
        className="align-top"
      >
        {tries}
      </TableCell>
      <TableCell className="align-top">
        <div className="flex flex-wrap gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={advance.isPending}
            aria-label={translate("crm.server.queue.advance_named", {
              from: item.returnPath,
            })}
            onClick={() => advance.mutate()}
          >
            {translate("crm.server.queue.advance")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            aria-label={translate("crm.server.queue.delete_named", {
              from: item.returnPath,
            })}
            onClick={() => remove.mutate()}
          >
            {translate("crm.admin.delete")}
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
};

/** The outgoing queue: filter, search, bring the next attempt forward, delete. */
export const QueueTab = () => {
  const translate = useTranslate();
  const api = useServerApi();
  const [state, setState] = useState<QueueState | "all">("all");
  const [text, setText] = useState("");
  const q = text.trim();
  const queue = useQuery({
    queryKey: [...KEYS.queue, state, q],
    queryFn: () =>
      api.queue({ ...(state === "all" ? {} : { state }), ...(q ? { q } : {}) }),
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.server.queue.show")}
          <SelectField
            value={state}
            onChange={(e) => setState(e.target.value as QueueState | "all")}
          >
            {(["all", "scheduled", "failing", "failed"] as const).map((v) => (
              <option key={v} value={v}>
                {translate(`crm.server.queue.${v}`)}
              </option>
            ))}
          </SelectField>
        </label>
        <label className="flex min-w-[220px] flex-col gap-1 text-sm">
          {translate("crm.server.queue.search")}
          <TextField value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        {translate("crm.server.queue.advance_note")}
      </p>
      <ErrorLine error={queue.error} />
      {queue.data?.partial ? (
        <p className="text-xs text-muted-foreground">
          {translate("crm.server.queue.partial", { total: queue.data.total })}
        </p>
      ) : null}
      {queue.data?.items.length === 0 ? (
        <EmptyState>{translate("crm.server.queue.empty")}</EmptyState>
      ) : (
        <Table className={STACKED_TABLE}>
          <TableHeader>
            <TableRow>
              <TableHead>{translate("crm.server.queue.id")}</TableHead>
              <TableHead>{translate("crm.server.queue.from")}</TableHead>
              <TableHead>{translate("crm.server.queue.to")}</TableHead>
              <TableHead>{translate("crm.server.queue.state")}</TableHead>
              <TableHead>{translate("crm.server.queue.tries")}</TableHead>
              <TableHead>
                <span className="sr-only">
                  {translate("crm.server.queue.actions")}
                </span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {queue.data?.items.map((item) => (
              <QueueRow key={item.id} item={item} />
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
};
