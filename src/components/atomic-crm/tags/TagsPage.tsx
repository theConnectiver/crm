import { Pencil, Trash2 } from "lucide-react";
import { useDelete, useNotify, useRefresh, useTranslate } from "ra-core";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import type { Tag } from "../types";
import { TagEditModal } from "./TagEditModal";
import { useTags } from "./useTags";

/**
 * The CRM tags: one list, a row per tag (colour, name, edit, delete). The
 * "Nouvelle étiquette" button is the one of the top bar. Deleting acts at once,
 * with no confirmation.
 */
export const TagsPage = () => {
  const translate = useTranslate();
  const notify = useNotify();
  const refresh = useRefresh();
  const { data: tags = [], isPending } = useTags();
  const [editing, setEditing] = useState<Tag | null>(null);
  const [deleteOne] = useDelete<Tag>();

  const remove = (tag: Tag) =>
    deleteOne(
      "tags",
      { id: tag.id, previousData: tag },
      {
        mutationMode: "pessimistic",
        onSuccess: () => refresh(),
        onError: () => notify("ra.notification.http_error", { type: "error" }),
      },
    );

  return (
    <section>
      <h1 className="text-[22px] font-semibold">
        {translate("crm.shell.items.tags")}
      </h1>
      {!isPending && tags.length === 0 ? (
        <p className="mt-6 text-center text-[13px] text-muted-foreground">
          {translate("resources.tags.empty")}
        </p>
      ) : (
        <ul className="mt-4">
          {tags.map((tag) => (
            <li
              key={tag.id}
              className="flex items-center gap-1 border-b border-border"
            >
              <span className="flex h-11 min-w-0 flex-1 items-center gap-3 text-sm">
                <span
                  aria-hidden="true"
                  className="size-3 shrink-0 rounded-full"
                  style={{ backgroundColor: tag.color }}
                />
                <span className="truncate">{tag.name}</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label={translate("resources.tags.action.edit_named", {
                  name: tag.name,
                })}
                onClick={() => setEditing(tag)}
              >
                <Pencil />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label={translate("resources.tags.action.delete_named", {
                  name: tag.name,
                })}
                onClick={() => remove(tag)}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <TagEditModal
          tag={editing}
          open
          onClose={() => setEditing(null)}
          onSuccess={async () => setEditing(null)}
        />
      ) : null}
    </section>
  );
};
