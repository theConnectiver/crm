import { useTranslate } from "ra-core";
import { useState } from "react";
import { useLocation } from "react-router";

import { IconAction, IconActionLink } from "../misc/IconAction";
import { GlobalSearchButton } from "../search/GlobalSearchButton";
import { TagCreateModal } from "../tags/TagCreateModal";
import { TaskCreateSheet } from "../tasks/TaskCreateSheet";
import { primaryActionFor } from "./primaryAction";

/** The command field (it opens the palette, Ctrl+K) and the screen's primary button, an icon with its name as tooltip. */
export const TopBar = () => {
  const translate = useTranslate();
  const { pathname } = useLocation();
  const action = primaryActionFor(pathname);
  const [taskOpen, setTaskOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);

  return (
    <header className="flex items-center gap-3 px-6 py-3 max-md:px-4">
      <GlobalSearchButton />
      {action?.kind === "link" ? (
        <IconActionLink
          action={action.icon}
          variant="default"
          to={action.to}
          label={translate(action.labelKey)}
          className="size-10 shrink-0 max-md:size-11"
        />
      ) : null}
      {action?.kind === "new-task" ? (
        <>
          <IconAction
            action={action.icon}
            variant="default"
            label={translate(action.labelKey)}
            className="size-10 shrink-0 max-md:size-11"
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
            className="size-10 shrink-0 max-md:size-11"
            onClick={() => setTagOpen(true)}
          />
          <TagCreateModal open={tagOpen} onClose={() => setTagOpen(false)} />
        </>
      ) : null}
    </header>
  );
};
