import { Inbox } from "lucide-react";
import { ResizableTable, ResizableTableHead } from "../misc/ResizableTable";
import { EmptyState } from "../misc/EmptyState";
import { useTranslate } from "ra-core";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import {
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { useServerApi, type QueueItem, type QueueState } from "./serverApi";
import { formatDateTime } from "./serverFormat";
import { ErrorLine, STACKED_TABLE, TextField, SelectField } from "./serverUi";
import { KEYS } from "./useServerData";
import { IconAction } from "../misc/IconAction";
import { useUndoableDelete } from "../misc/undoableDelete";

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

const QueueRow = ({
  item,
  onDelete,
}: {
  item: QueueItem;
  onDelete: () => void;
}) => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEYS.queue });
  // R14: Stalwart has no "send now"; this moves the next attempt date to now.
  const advance = useMutation({
    mutationFn: () => api.advanceQueueRetry(item.id),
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
        <ErrorLine error={advance.error} />
      </TableCell>
      <TableCell
        data-label={translate("crm.server.queue.tries")}
        className="align-top"
      >
        {tries}
      </TableCell>
      <TableCell className="align-top">
        <div className="flex flex-wrap gap-1">
          <IconAction
            action="advanceQueue"
            variant="outline"
            label={translate("crm.server.queue.advance_named", {
              from: item.returnPath,
            })}
            type="button"
            onClick={() => advance.mutate()}
            disabled={advance.isPending}
          />
          <IconAction
            action="trash"
            variant="outline"
            tone="danger"
            label={translate("crm.server.queue.delete_named", {
              from: item.returnPath,
            })}
            type="button"
            onClick={onDelete}
          />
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
  const queryClient = useQueryClient();
  const { undoableDelete, isHidden } = useUndoableDelete();
  const items = queue.data?.items.filter((item) => !isHidden(item.id));
  // The row goes at once; the DELETE is sent when the "Annuler" toast expires.
  // The server audits the deletion with the envelope first.
  const removeMessage = (item: QueueItem) =>
    undoableDelete({
      id: item.id,
      message: translate("crm.server.queue.deleted", { from: item.returnPath }),
      run: async () => {
        await api.deleteQueued(item.id);
        await queryClient.invalidateQueries({ queryKey: KEYS.queue });
      },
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
      {items?.length === 0 ? (
        <EmptyState icon={Inbox} title={translate("crm.server.queue.empty")} />
      ) : (
        <ResizableTable
          storeKey="crm.table.QueueTab.1.widths"
          className={STACKED_TABLE}
        >
          <TableHeader>
            <TableRow>
              <ResizableTableHead>
                {translate("crm.server.queue.id")}
              </ResizableTableHead>
              <ResizableTableHead>
                {translate("crm.server.queue.from")}
              </ResizableTableHead>
              <ResizableTableHead>
                {translate("crm.server.queue.to")}
              </ResizableTableHead>
              <ResizableTableHead>
                {translate("crm.server.queue.state")}
              </ResizableTableHead>
              <ResizableTableHead>
                {translate("crm.server.queue.tries")}
              </ResizableTableHead>
              <ResizableTableHead>
                <span className="sr-only">
                  {translate("crm.server.queue.actions")}
                </span>
              </ResizableTableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items?.map((item) => (
              <QueueRow
                key={item.id}
                item={item}
                onDelete={() => removeMessage(item)}
              />
            ))}
          </TableBody>
        </ResizableTable>
      )}
    </div>
  );
};
