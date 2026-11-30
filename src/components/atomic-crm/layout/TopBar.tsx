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
          className={cn(
            buttonVariants({ size: "lg" }),
            "shrink-0 max-[759px]:h-11",
          )}
        >
          <Plus />
          {translate(action.labelKey)}
        </Link>
      ) : null}
      {action?.kind === "new-task" ? (
        <>
          <Button
            size="lg"
            className="shrink-0 max-[759px]:h-11"
            onClick={() => setTaskOpen(true)}
          >
            <Plus />
            {translate(action.labelKey)}
          </Button>
          <TaskCreateSheet open={taskOpen} onOpenChange={setTaskOpen} />
        </>
      ) : null}
      {action?.kind === "new-tag" ? (
        <>
          <Button
            size="lg"
            className="shrink-0 max-[759px]:h-11"
            onClick={() => setTagOpen(true)}
          >
            <Plus />
            {translate(action.labelKey)}
          </Button>
          <TagCreateModal open={tagOpen} onClose={() => setTagOpen(false)} />
        </>
      ) : null}
    </header>
  );
};
