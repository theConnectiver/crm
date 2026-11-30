import { useTranslate } from "ra-core";
import { useState } from "react";

import type { Tag } from "../types";
import { TagEditModal } from "../tags/TagEditModal";
import { useTags } from "../tags/useTags";

/**
 * The CRM tags, with a way to open each one. Stand-in until UX-Tags rebuilds
 * the screen; the "Nouvelle étiquette" button is the one of the top bar.
 */
export const TagsPage = () => {
  const translate = useTranslate();
  const { data: tags = [], isPending } = useTags();
  const [editing, setEditing] = useState<Tag | null>(null);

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
            <li key={tag.id} className="border-b border-border">
              <button
                type="button"
                onClick={() => setEditing(tag)}
                className="flex h-11 w-full items-center gap-3 text-left text-sm"
              >
                <span
                  aria-hidden="true"
                  className="size-3 rounded-full"
                  style={{ backgroundColor: tag.color }}
                />
                {tag.name}
              </button>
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
