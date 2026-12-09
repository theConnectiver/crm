import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslate } from "ra-core";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { PageShell } from "../layout/PageShell";
import { NOTIFICATIONS_KEY } from "../hub/events/useHubEvents";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { IconAction } from "../misc/IconAction";
import { RowsSkeleton, ScreenHeader, Tile } from "../settings/Tile";
import { Bell } from "lucide-react";
import {
  safeTarget,
  type AppNotification,
  type NotificationsApi,
} from "./notificationsApi";
import { notificationsApi, useLiveNotifications } from "./useNotifications";

const Row = ({
  item,
  onOpen,
  onMarkRead,
}: {
  item: AppNotification;
  onOpen: (item: AppNotification) => void;
  onMarkRead: (item: AppNotification) => void;
}) => {
  const translate = useTranslate();
  const locale = useLocale();
  const when = new Date(item.createdAt).toLocaleString(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <li
      data-testid="notification-row"
      data-unread={item.read ? "false" : "true"}
      className="flex items-center gap-2 border-b border-border/60 py-1 last:border-b-0"
    >
      <button
        type="button"
        onClick={() => onOpen(item)}
        className="flex min-h-11 min-w-0 grow flex-col items-start justify-center gap-0.5 text-left"
      >
        <span className="text-xs text-muted-foreground">
          {translate(`crm.notifications.kind.${item.kind}`)} · {when}
        </span>
        <span
          className={
            item.read
              ? "w-full truncate text-sm"
              : "w-full truncate text-sm font-semibold"
          }
        >
          {item.title}
        </span>
        <span className="w-full truncate text-sm text-muted-foreground">
          {item.body}
        </span>
      </button>
      {item.read ? null : (
        <IconAction
          action="markRead"
          label={translate("crm.notifications.mark_read")}
          className="size-10 shrink-0 max-md:size-11"
          onClick={() => onMarkRead(item)}
        />
      )}
    </li>
  );
};

export const NotificationsPage = ({
  api = notificationsApi,
}: {
  api?: NotificationsApi;
}) => {
  const translate = useTranslate();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data, error, refetch } = useLiveNotifications(api);

  const apply = async (run: () => Promise<unknown>) => {
    try {
      await run();
      await queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
    } catch {
      toast.error(translate("crm.errors.generic"));
    }
  };
  const markRead = (item: AppNotification) =>
    apply(() => api.markRead(item.id));
  const open = (item: AppNotification) => {
    if (!item.read) void markRead(item);
    void navigate(safeTarget(item.url));
  };

  return (
    <PageShell className="flex flex-col gap-6 py-4 md:py-6">
      <ScreenHeader
        title={translate("crm.notifications.title")}
        subtitle={translate("crm.notifications.subtitle")}
        action={
          data && data.unread > 0 ? (
            <IconAction
              action="markAllRead"
              label={translate("crm.notifications.mark_all_read")}
              className="size-10 shrink-0 max-md:size-11"
              onClick={() => void apply(() => api.markAllRead())}
            />
          ) : null
        }
      />
      <Tile className="flex flex-col gap-1">
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : data === undefined ? (
          <RowsSkeleton label={translate("crm.errors.loading")} />
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={Bell}
            title={translate("crm.notifications.empty")}
            hint={translate("crm.notifications.empty_hint")}
          />
        ) : (
          <ul>
            {data.items.map((item) => (
              <Row
                key={item.id}
                item={item}
                onOpen={open}
                onMarkRead={(i) => void markRead(i)}
              />
            ))}
          </ul>
        )}
      </Tile>
    </PageShell>
  );
};
NotificationsPage.path = "/notifications";
