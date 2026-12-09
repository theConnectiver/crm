import { History } from "lucide-react";
import { useLocale, useTranslate } from "ra-core";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";

import { PageShell } from "../layout/PageShell";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { IconAction } from "../misc/IconAction";
import { IconChip, RowsSkeleton, ScreenHeader, Tile } from "../settings/Tile";
import {
  ACTOR_FILTERS,
  createAuditApi,
  type ActorFilter,
  type AuditApi,
  type AuditItem,
} from "./auditApi";

const defaultApi = createAuditApi();

const AuditRow = ({
  item,
  busy,
  onUndo,
}: {
  item: AuditItem;
  busy: boolean;
  onUndo: (item: AuditItem) => void;
}) => {
  const translate = useTranslate();
  const locale = useLocale();
  const t = (key: string, args: object = {}) =>
    translate(`crm.activity.${key}`, args);
  const when = new Date(item.at).toLocaleString(locale, {
    dateStyle: "long",
    timeStyle: "short",
  });
  const entity = translate(`crm.activity.entities.${item.entity}`, {
    _: item.entity,
  });
  const actor = item.actorLabel
    ? t(`actor_named.${item.actorKind}`, { name: item.actorLabel })
    : t(`actor.${item.actorKind}`);
  return (
    <li
      data-testid="audit-row"
      className="flex items-start gap-3 border-b border-border/60 py-3 last:border-b-0"
    >
      <IconChip icon={History} />
      <div className="flex min-w-0 grow flex-col gap-0.5">
        <strong className="font-medium break-words">
          {t(`action.${item.action}`, { entity, id: item.recordId })}
        </strong>
        <span className="text-xs break-words text-muted-foreground">
          {actor}
          {" · "}
          {when}
        </span>
        <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="default">{t(`actor.${item.actorKind}`)}</Badge>
          {item.cause?.startsWith("undo:") && <span>{t("is_undo")}</span>}
        </span>
      </div>
      {item.undoable && (
        <IconAction
          action="cancel"
          variant="outline"
          label={t("undo")}
          type="button"
          disabled={busy}
          onClick={() => onUndo(item)}
        />
      )}
    </li>
  );
};

/** The "Activité" screen: every audited change, who made it, and an undo entry. */
export const ActivityPage = ({ api = defaultApi }: { api?: AuditApi }) => {
  const translate = useTranslate();
  const t = (key: string, args: object = {}) =>
    translate(`crm.activity.${key}`, args);
  const [filter, setFilter] = useState<ActorFilter>("all");
  const [items, setItems] = useState<AuditItem[]>();
  const [next, setNext] = useState<number | null>(null);
  const [failure, setFailure] = useState<{ error: unknown }>();
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    (actor: ActorFilter) => {
      setItems(undefined);
      return api
        .list(actor)
        .then((page) => {
          setItems(page.items);
          setNext(page.nextBefore);
          setFailure(undefined);
        })
        .catch((error) => setFailure({ error }));
    },
    [api],
  );
  useEffect(() => {
    void load(filter);
  }, [load, filter]);

  const more = async () => {
    if (next === null) return;
    setBusy(true);
    try {
      const page = await api.list(filter, next);
      setItems((current) => [...(current ?? []), ...page.items]);
      setNext(page.nextBefore);
    } catch {
      toast.error(t("error"));
    }
    setBusy(false);
  };

  const undo = async (item: AuditItem) => {
    setBusy(true);
    try {
      await api.undo(item.id);
      toast.success(t("undone"));
      await load(filter);
    } catch {
      toast.error(t("undo_failed"));
    }
    setBusy(false);
  };

  return (
    <PageShell className="flex flex-col gap-6 py-4 md:py-6">
      <ScreenHeader
        title={translate("crm.shell.items.activity")}
        subtitle={t("subtitle")}
      />
      <Tile className="flex flex-col gap-3">
        <Segmented
          aria-label={t("filter")}
          className="w-full flex-wrap"
          value={filter}
          onValueChange={(value) => setFilter(value as ActorFilter)}
        >
          {ACTOR_FILTERS.map((value) => (
            <SegmentedItem key={value} value={value} className="px-2">
              {t(`filters.${value}`)}
            </SegmentedItem>
          ))}
        </Segmented>
        {failure ? (
          <ErrorState error={failure.error} onRetry={() => void load(filter)} />
        ) : (
          <>
            {items === undefined && (
              <RowsSkeleton label={translate("crm.errors.loading")} />
            )}
            {items?.length === 0 && (
              <EmptyState icon={History} title={t("empty")} />
            )}
            <ul>
              {items?.map((item) => (
                <AuditRow
                  key={item.id}
                  item={item}
                  busy={busy}
                  onUndo={(i) => void undo(i)}
                />
              ))}
            </ul>
            {next !== null && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void more()}
                className="min-h-11 rounded-lg border border-border bg-background px-4 text-sm font-medium hover:bg-muted disabled:opacity-50 md:min-h-9"
              >
                {t("more")}
              </button>
            )}
          </>
        )}
      </Tile>
    </PageShell>
  );
};
ActivityPage.path = "/activity-log";
