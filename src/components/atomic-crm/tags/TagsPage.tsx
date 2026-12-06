import { useDelete, useGetList, useNotify, useTranslate } from "ra-core";
import { Tag as TagIcon } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { EmptyState } from "../misc/EmptyState";
import { IconAction } from "../misc/IconAction";

import type { Contact, Tag } from "../types";
import { TagEditModal } from "./TagEditModal";
import { TagLabel } from "./TagLabel";
import { useTags } from "./useTags";

/**
 * "N contacts" for one tag, read from the total of the API (one row asked, the
 * total is what counts). The text is a link to the contact list filtered by the
 * tag, the same filter as the list's own tag filter (`tags@cs`).
 */
const TagUsage = ({ tag }: { tag: Tag }) => {
  const translate = useTranslate();
  const filter = { "tags@cs": `{${tag.id}}` };
  const { total } = useGetList<Contact>("contacts", {
    pagination: { page: 1, perPage: 1 },
    sort: { field: "id", order: "ASC" },
    filter,
  });

  if (total === undefined) return null;

  return (
    <Link
      to={`/contacts?filter=${encodeURIComponent(JSON.stringify(filter))}`}
      className="flex h-11 shrink-0 items-center rounded-md px-2 text-[13px] tabular-nums text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
    >
      {translate("resources.tags.usage", { smart_count: total })}
    </Link>
  );
};

/**
 * The CRM tags: one list, a row per tag (chip, number of contacts, edit,
 * delete). The "Nouvelle étiquette" button is the one of the top bar. Deleting
 * acts at once, with no confirmation; the notice offers "Annuler" (undoable
 * mutation, as for the other deletions).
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
        <EmptyState icon={TagIcon} title={translate("resources.tags.empty")} />
      ) : (
        <ul className="mt-4">
          {tags.map((tag) => (
            <li
              key={tag.id}
              className="flex items-center gap-1 border-b border-border"
            >
              <span className="flex h-11 min-w-0 flex-1 items-center">
                <TagLabel
                  name={tag.name}
                  color={tag.color}
                  className="inline-block max-w-full truncate align-top"
                />
              </span>
              <TagUsage tag={tag} />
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
