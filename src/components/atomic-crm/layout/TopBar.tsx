import { useGetIdentity, useTranslate } from "ra-core";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { useIsMobile } from "@/hooks/use-mobile";
import { useShortcut } from "@/hooks/useShortcuts";
import { IconAction, IconActionLink } from "../misc/IconAction";
import { GlobalSearchButton } from "../search/GlobalSearchButton";
import { TagCreateModal } from "../tags/TagCreateModal";
import { TaskCreateSheet } from "../tasks/TaskCreateSheet";
import { accountIdentity } from "./accountIdentity";
import { activeNavItem } from "./navModel";
import { primaryActionFor } from "./primaryAction";
import { NotificationBell } from "../notifications/NotificationBell";
import { AccountMenu } from "./Sidebar";

/**
 * Desktop: the command field (it opens the palette) and the screen's primary
 * button. Phone: one 52 px bar with the screen title, the search icon, the
 * primary button and the account avatar.
 */
export const TopBar = () => {
  const translate = useTranslate();
  const { pathname } = useLocation();
  const action = primaryActionFor(pathname);
  const [taskOpen, setTaskOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const isMobile = useIsMobile();
  const navigate = useNavigate();

  // N runs the screen's primary action, the same as its top-bar button.
  useShortcut({
    id: "create",
    group: "screen",
    labelKey: action?.labelKey ?? "crm.shell.new_contact",
    combos: [["n"]],
    enabled: action !== null,
    handler: () => {
      if (action?.kind === "link") navigate(action.to);
      else if (action?.kind === "new-task") setTaskOpen(true);
      else if (action?.kind === "new-tag") setTagOpen(true);
    },
  });
  const { data: identity } = useGetIdentity();
  const account = accountIdentity(identity);
  const entry = activeNavItem(pathname);
  const title = entry
    ? translate(entry.labelKey)
    : pathname === "/"
      ? translate("crm.shell.home")
      : translate("crm.shell.brand");

  return (
    <header
      className={
        isMobile
          ? "sticky top-0 z-30 flex h-[var(--top-bar-height)] items-center gap-1 border-b bg-background pt-[env(safe-area-inset-top)] pr-2 pl-4"
          : "flex h-[var(--desktop-top-bar-height)] items-center gap-3 px-6 pt-5 pb-1"
      }
    >
      {isMobile ? (
        <p className="min-w-0 flex-1 truncate text-base font-semibold">
          {title}
        </p>
      ) : null}
      <GlobalSearchButton variant={isMobile ? "icon" : "labelled"} />
      <NotificationBell />
      {action?.kind === "link" ? (
        <IconActionLink
          action={action.icon}
          variant="default"
          to={action.to}
          label={translate(action.labelKey)}
          className="size-10 shrink-0 shadow-sm max-md:size-11"
        />
      ) : null}
      {action?.kind === "new-task" ? (
        <>
          <IconAction
            action={action.icon}
            variant="default"
            label={translate(action.labelKey)}
            className="size-10 shrink-0 shadow-sm max-md:size-11"
            onClick={() => setTaskOpen(true)}
          />
          <TaskCreateSheet open={taskOpen} onOpenChange={setTaskOpen} />
        </>
      ) : null}
      {action?.kind === "new-tag" ? (
        <>
          <IconAction
            action={action.icon}
            variant="default"
            label={translate(action.labelKey)}
            className="size-10 shrink-0 shadow-sm max-md:size-11"
            onClick={() => setTagOpen(true)}
          />
          <TagCreateModal open={tagOpen} onClose={() => setTagOpen(false)} />
        </>
      ) : null}
      {isMobile ? (
        <AccountMenu
          compact
          name={account.name}
          email={account.email}
          avatar={identity?.avatar}
        />
      ) : null}
    </header>
  );
};
