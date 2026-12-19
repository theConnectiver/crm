import { ClipboardCheck } from "lucide-react";
import { useLocale, useTranslate } from "ra-core";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";

import { PageShell } from "../layout/PageShell";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { IconAction } from "../misc/IconAction";
import { IconChip, RowsSkeleton, ScreenHeader, Tile } from "../settings/Tile";
import {
  createApprovalsApi,
  type ApprovalStatus,
  type ApprovalsApi,
  type PendingAction,
} from "./approvalsApi";
import { useAllActions, usePendingList } from "./usePendingCount";

const defaultApi = createApprovalsApi();

const FILTERS = ["pending", "approved", "rejected", "expired"] as const;
type Filter = (typeof FILTERS)[number];

const FILTER_STATUSES: Record<Filter, ApprovalStatus[]> = {
  pending: ["pending"],
  approved: ["approved", "executed", "failed"],
  rejected: ["rejected"],
  expired: ["expired"],
};

const RISKS = ["high", "medium"] as const;

const BADGE: Record<ApprovalStatus, "default" | "ok" | "warning" | "error"> = {
  pending: "warning",
  approved: "ok",
  executed: "ok",
  failed: "error",
  rejected: "error",
  expired: "default",
};

const requesterLabel = (
  requester: string,
  t: (key: string, args?: object) => string,
) => {
  const [kind, id] = requester.split(":");
  if (kind === "oauth") return t("requester_oauth", { id });
  if (kind === "token") return t("requester_key", { id });
  return requester;
};

const ApprovalRow = ({
  action,
  busy,
  onDecide,
}: {
  action: PendingAction;
  busy: boolean;
  onDecide: (action: PendingAction, to: "approve" | "reject") => void;
}) => {
  const translate = useTranslate();
  const locale = useLocale();
  const t = (key: string, args: object = {}) =>
    translate(`crm.approvals.${key}`, args);
  const [open, setOpen] = useState(false);
  const detail = action.preview ?? action.body;
  const when = new Date(action.createdAt).toLocaleString(locale, {
    dateStyle: "long",
    timeStyle: "short",
  });
  return (
    <li
      data-testid="approval-row"
      className="flex flex-col gap-2 border-b border-border/60 py-3 last:border-b-0"
    >
      <div className="flex items-start gap-3">
        <IconChip icon={ClipboardCheck} />
        <div className="flex min-w-0 grow flex-col gap-0.5">
          <strong className="font-medium break-words">{action.summary}</strong>
          <span className="text-xs text-muted-foreground">
            {t("requested_by", {
              requester: requesterLabel(action.requester, t),
            })}
            {" · "}
            {when}
          </span>
          <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant={BADGE[action.status]}>
              {t(`status.${action.status}`)}
            </Badge>
            {action.resultStatus !== null && (
              <span>{t("result_code", { code: action.resultStatus })}</span>
            )}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <IconAction
            action={open ? "collapse" : "expand"}
            variant="outline"
            label={open ? t("hide_preview") : t("show_preview")}
            aria-expanded={open}
            type="button"
            onClick={() => setOpen((v) => !v)}
          />
          {action.status === "pending" && (
            <>
              <IconAction
                action="approve"
                variant="outline"
                label={t("approve")}
                type="button"
                disabled={busy}
                onClick={() => onDecide(action, "approve")}
              />
              <IconAction
                action="reject"
                variant="outline"
                tone="danger"
                label={t("reject")}
                type="button"
                disabled={busy}
                onClick={() => onDecide(action, "reject")}
              />
            </>
          )}
        </div>
      </div>
      {open && (
        <pre
          data-testid="approval-preview"
          className="max-h-72 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap break-all"
        >
          {`${action.method} ${action.url}\n${JSON.stringify(detail, null, 2) ?? ""}`}
        </pre>
      )}
    </li>
  );
};

/** The "À valider" screen: what AI clients asked for, waiting for a person to decide. */
export const ApprovalsPage = ({ api = defaultApi }: { api?: ApprovalsApi }) => {
  const translate = useTranslate();
  const t = (key: string, args: object = {}) =>
    translate(`crm.approvals.${key}`, args);
  const [filter, setFilter] = useState<Filter>("pending");
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();

  // Same query as the sidebar badge: the count and the rows cannot disagree.
  const pending = usePendingList(api);
  const history = useAllActions(api, filter !== "pending");
  const active = filter === "pending" ? pending : history;
  const failure = active.isError ? { error: active.error } : undefined;
  const load = () => queryClient.invalidateQueries({ queryKey: ["approvals"] });

  const decide = async (action: PendingAction, to: "approve" | "reject") => {
    setBusy(true);
    try {
      const done = await api[to](action.id);
      if (to === "reject") toast(t("rejected_toast"));
      else if (done.status === "executed") toast.success(t("executed_toast"));
      else toast.error(t("failed_toast", { code: done.resultStatus ?? "?" }));
    } catch {
      toast.error(t("error"));
    }
    setBusy(false);
    await load();
  };

  const rows = active.data?.filter((a) =>
    FILTER_STATUSES[filter].includes(a.status),
  );
  const pendingCount = pending.data?.length ?? 0;

  return (
    <PageShell className="flex flex-col gap-6 py-4 md:py-6">
      <ScreenHeader
        title={translate("crm.shell.items.approvals")}
        subtitle={t("subtitle")}
      />
      <Tile className="flex flex-col gap-3">
        <Segmented
          aria-label={t("filter")}
          className="w-full flex-wrap"
          value={filter}
          onValueChange={(value) => setFilter(value as Filter)}
        >
          {FILTERS.map((value) => (
            <SegmentedItem key={value} value={value} className="px-2">
              {t(`filters.${value}`)}
              {value === "pending" && pendingCount > 0
                ? ` (${pendingCount})`
                : ""}
            </SegmentedItem>
          ))}
        </Segmented>
        {failure ? (
          <ErrorState error={failure.error} onRetry={() => void load()} />
        ) : (
          <>
            {rows === undefined && <RowsSkeleton />}
            {rows?.length === 0 && (
              <EmptyState
                icon={ClipboardCheck}
                title={t(`empty.${filter}`)}
                hint={filter === "pending" ? t("empty_hint") : undefined}
              />
            )}
            {RISKS.map((risk) => {
              const group = rows?.filter((a) => a.risk === risk) ?? [];
              if (group.length === 0) return null;
              return (
                <section
                  key={risk}
                  data-testid={`approval-group-${risk}`}
                  aria-labelledby={`approval-group-${risk}-title`}
                >
                  <h3
                    id={`approval-group-${risk}-title`}
                    className="text-sm font-medium"
                  >
                    {t(`risk.${risk}`, { smart_count: group.length })}
                  </h3>
                  <ul>
                    {group.map((action) => (
                      <ApprovalRow
                        key={action.id}
                        action={action}
                        busy={busy}
                        onDecide={(a, to) => void decide(a, to)}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
          </>
        )}
      </Tile>
    </PageShell>
  );
};
ApprovalsPage.path = "/approvals";
