import {
  useGetMany,
  useRecordContext,
  useTranslate,
  useUpdate,
  type Identifier,
} from "ra-core";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { ActionGlyph, IconMenuTrigger } from "../misc/IconAction";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

import { TagChip } from "../tags/TagChip";
import { getTagBackgroundColor, getTagTextColor } from "../tags/colors";
import { TagCreateModal } from "../tags/TagCreateModal";
import { TagLimitHint, TagSearchInput } from "../tags/TagSearch";
import { useTagSearch } from "../tags/useTagSearch";
import { useTags } from "../tags/useTags";
import type { Contact, Tag } from "../types";

export const TagsListEdit = () => {
  const record = useRecordContext<Contact>();
  const [open, setOpen] = useState(false);
  const translate = useTranslate();

  const {
    data: allTags,
    total: totalTags,
    isPending: isPendingAllTags,
  } = useTags();
  const { data: tags, isPending: isPendingRecordTags } = useGetMany<Tag>(
    "tags",
    { ids: record?.tags },
    { enabled: record && record.tags && record.tags.length > 0 },
  );
  const [update] = useUpdate<Contact>(undefined, undefined, {
    mutationMode: "optimistic",
    onError: () => {
      toast.error(translate("resources.tags.action.update_failed"));
    },
  });

  const unselectedTags =
    allTags &&
    record &&
    allTags.filter((tag) => !record.tags?.includes(tag.id));

  const { query, setQuery, visibleTags, hasSearch } =
    useTagSearch(unselectedTags);

  const handleTagAdd = (id: number) => {
    if (!record) {
      throw new Error("No contact record found");
    }
    const tags = [...(record.tags ?? []), id];
    update("contacts", {
      id: record.id,
      data: { tags },
      previousData: record,
    });
  };

  const handleTagDelete = async (id: Identifier) => {
    if (!record) {
      throw new Error("No contact record found");
    }
    const tags = record.tags.filter((tagId) => tagId !== id);
    await update("contacts", {
      id: record.id,
      data: { tags },
      previousData: record,
    });
  };

  const openTagCreateDialog = () => {
    setOpen(true);
  };

  const handleTagCreateClose = () => {
    setOpen(false);
  };

  const handleTagCreated = useCallback(
    async (tag: Tag) => {
      if (!record) {
        throw new Error("No contact record found");
      }

      await update(
        "contacts",
        {
          id: record.id,
          data: { tags: [...record.tags, tag.id] },
          previousData: record,
        },
        {
          onSuccess: () => {
            setOpen(false);
          },
        },
      );
    },
    [update, record],
  );

  if (isPendingRecordTags || isPendingAllTags) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {tags?.map((tag) => (
        <div key={tag.id}>
          <TagChip tag={tag} onUnlink={() => handleTagDelete(tag.id)} />
        </div>
      ))}

      <div>
        <DropdownMenu>
          <IconMenuTrigger
            action="add"
            label={translate("resources.tags.action.add")}
          />
          <DropdownMenuContent align="center" className="max-h-80">
            {hasSearch && <TagSearchInput value={query} onChange={setQuery} />}
            {visibleTags?.map((tag) => (
              <DropdownMenuItem
                key={tag.id}
                onClick={() => handleTagAdd(tag.id)}
              >
                <Badge
                  variant="secondary"
                  className="text-sm md:text-xs font-normal"
                  style={{
                    backgroundColor: getTagBackgroundColor(tag.color),
                    color: getTagTextColor(tag.color),
                  }}
                >
                  {tag.name}
                </Badge>
              </DropdownMenuItem>
            ))}
            <TagLimitHint total={totalTags} returned={allTags?.length} />
            <DropdownMenuItem onClick={openTagCreateDialog}>
              <ActionGlyph action="newTag" />
              {translate("resources.tags.action.create")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <TagCreateModal
        open={open}
        onClose={handleTagCreateClose}
        onSuccess={handleTagCreated}
      />
    </div>
  );
};
