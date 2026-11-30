import { Plus } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState } from "react";
import { Link, useLocation } from "react-router";

import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { GlobalSearchButton } from "../search/GlobalSearchButton";
import { TagCreateModal } from "../tags/TagCreateModal";
import { TaskCreateSheet } from "../tasks/TaskCreateSheet";
import { primaryActionFor } from "./primaryAction";

// 44 px square (label read by screen readers only) below 760 px, so the command
// field keeps the width.
const PRIMARY_CLASS = "shrink-0 max-[759px]:size-11 max-[759px]:px-0";

/** The command field (it opens the palette, Ctrl+K) and the screen's primary button. */
export const TopBar = () => {
  const translate = useTranslate();
  const { pathname } = useLocation();
  const action = primaryActionFor(pathname);
  const [taskOpen, setTaskOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);

  return (
    <header className="flex items-center gap-3 px-6 py-3 max-[759px]:px-4">
      <GlobalSearchButton />
      {action?.kind === "link" ? (
        <Link
          to={action.to}
          className={cn(buttonVariants({ size: "lg" }), PRIMARY_CLASS)}
        >
          <Plus />
          <span className="max-[759px]:sr-only">
            {translate(action.labelKey)}
          </span>
        </Link>
      ) : null}
      {action?.kind === "new-task" ? (
        <>
          <Button
            size="lg"
            className={PRIMARY_CLASS}
            onClick={() => setTaskOpen(true)}
          >
            <Plus />
            <span className="max-[759px]:sr-only">
              {translate(action.labelKey)}
            </span>
          </Button>
          <TaskCreateSheet open={taskOpen} onOpenChange={setTaskOpen} />
        </>
      ) : null}
      {action?.kind === "new-tag" ? (
        <>
          <Button
            size="lg"
            className={PRIMARY_CLASS}
            onClick={() => setTagOpen(true)}
          >
            <Plus />
            <span className="max-[759px]:sr-only">
              {translate(action.labelKey)}
            </span>
          </Button>
          <TagCreateModal open={tagOpen} onClose={() => setTagOpen(false)} />
        </>
      ) : null}
    </header>
  );
};
