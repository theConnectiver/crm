import { useTranslate } from "ra-core";

import { IconActionLink } from "../misc/IconAction";
import { NOTIFICATIONS_PATH } from "../root/paths";
import { IconAction } from "../misc/IconAction";
import type { NotificationsApi } from "./notificationsApi";
import {
  notificationsApi,
  useNotificationActions,
  useNotifications,
} from "./useNotifications";

/** The bell of the top bar: opens the notification list, with the unread count. */
export const NotificationBell = ({
  api = notificationsApi,
}: {
  api?: NotificationsApi;
}) => {
  const translate = useTranslate();
  const { data } = useNotifications(api, { live: false });
  const actions = useNotificationActions(api);
  const unread = data?.unread ?? 0;
  return (
    <>
      <span className="relative shrink-0">
        <IconActionLink
          action="notifications"
          label={translate("crm.notifications.bell", { smart_count: unread })}
          to={NOTIFICATIONS_PATH}
          className="size-10 max-md:size-11"
        />
        {unread > 0 ? (
          <span
            data-testid="notification-badge"
            aria-hidden="true"
            className="pointer-events-none absolute top-0.5 right-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-4 font-semibold text-primary-foreground"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </span>
      {unread > 0 ? (
        <IconAction
          action="markAllRead"
          label={translate("crm.notifications.mark_all_read")}
          className="size-10 max-md:size-11"
          onClick={actions.markAllRead}
        />
      ) : null}
    </>
  );
};
