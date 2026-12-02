import { useDelete, useNotify, useTranslate } from "ra-core";
import { useState } from "react";

import { IconAction } from "../misc/IconAction";

import type { Tag } from "../types";
import { TagEditModal } from "./TagEditModal";
import { useTags } from "./useTags";

/**
 * The CRM tags: one list, a row per tag (colour, name, edit, delete). The
 * "Nouvelle étiquette" button is the one of the top bar. Deleting acts at once,
 * with no confirmation; the notice offers "Annuler" (undoable mutation, as for
 * the other deletions).
 */
export const TagsPage = () => {
  const translate = useTranslate();
  const notify = useNotify();
  const { data: tags = [], isPending } = useTags();
  const [editing, setEditing] = useState<Tag | null>(null);
  const [deleteOne] = useDelete<Tag>();

  const remove = (tag: Tag) =>
    deleteOne(
      "tags",
      { id: tag.id, previousData: tag },
      {
        mutationMode: "undoable",
        onSuccess: () =>
          notify("resources.tags.deleted", { type: "info", undoable: true }),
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
              <IconAction
                action="edit"
                label={translate("resources.tags.action.edit_named", {
                  name: tag.name,
                })}
                onClick={() => setEditing(tag)}
              />
              <IconAction
                action="trash"
                tone="danger"
                label={translate("resources.tags.action.delete_named", {
                  name: tag.name,
                })}
                onClick={() => remove(tag)}
              />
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
