import { useTranslate } from "ra-core";
import { useState } from "react";
import { ActionGlyph } from "../misc/IconAction";

import type { Tag } from "../types";
import { TagEditModal } from "./TagEditModal";
import { TagLabel } from "./TagLabel";

type TagChipProps = {
  tag: Tag;

  onUnlink: () => Promise<void>;
};

export function TagChip({ tag, onUnlink }: TagChipProps) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);

  const handleClose = () => {
    setOpen(false);
  };

  const handleClick = () => {
    setOpen(true);
  };

  return (
    <>
      <TagLabel
        name={tag.name}
        color={tag.color}
        title={tag.name}
        className="max-w-full min-w-0 cursor-pointer truncate transition-opacity hover:opacity-80"
        onClick={handleClick}
      >
        <button
          type="button"
          aria-label={translate("ra.action.remove")}
          onClick={(e) => {
            e.stopPropagation();
            onUnlink();
          }}
          className="transition-colors p-0 ml-1 cursor-pointer"
        >
          <ActionGlyph
            action="composerClose"
            className="w-4 h-4 md:w-3 md:h-3"
          />
        </button>
      </TagLabel>
      <TagEditModal tag={tag} open={open} onClose={handleClose} />
    </>
  );
}
