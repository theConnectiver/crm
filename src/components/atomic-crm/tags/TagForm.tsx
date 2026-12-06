import { IconAction } from "../misc/IconAction";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useTranslate } from "ra-core";
import { InputControl } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

import type { Tag } from "../types";
import { fieldContainerClass } from "../companies/CompanyFields";
import { colors, DEFAULT_TAG_COLOR } from "./colors";
import { RoundButton } from "./RoundButton";
import { TagLabel } from "./TagLabel";

type TagFormProps = {
  open: boolean;
  cancelLabel?: string;
  tag?: Pick<Tag, "name" | "color">;
  onCancel?(): void;
  onSubmit(tag: Pick<Tag, "name" | "color">): Promise<void>;
};

export function TagForm({
  open,
  cancelLabel,
  tag,
  onCancel,
  onSubmit,
}: TagFormProps) {
  const translate = useTranslate();
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState(DEFAULT_TAG_COLOR);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleNewTagNameChange = (event: ChangeEvent<HTMLInputElement>) => {
    setNewTagName(event.target.value);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsSubmitting(true);

    try {
      await onSubmit({ name: newTagName.trim(), color: newTagColor });
    } finally {
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    if (!open) {
      return;
    }

    setNewTagName(tag?.name ?? "");
    setNewTagColor(tag?.color ?? DEFAULT_TAG_COLOR);
    setIsSubmitting(false);
  }, [open, tag]);

  return (
    <form onSubmit={handleSubmit}>
      <div className="space-y-4 py-4">
        <div className="space-y-2">
          <Label htmlFor="tag-name">
            {translate("resources.tags.dialog.name_label")}
          </Label>
          {/* One surface: the wrapper carries the border and the focus outline. */}
          <div className={fieldContainerClass}>
            <InputControl
              id="tag-name"
              autoFocus
              value={newTagName}
              onChange={handleNewTagNameChange}
              placeholder={translate("resources.tags.dialog.name_placeholder")}
              className="border-0 focus-visible:outline-0"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label>{translate("resources.tags.dialog.color")}</Label>
          <div className="flex flex-wrap" role="group">
            {colors.map((color, index) => (
              <RoundButton
                key={color}
                color={color}
                label={translate("resources.tags.dialog.color_option", {
                  index: index + 1,
                })}
                selected={color === newTagColor}
                handleClick={() => {
                  setNewTagColor(color);
                }}
              />
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <Label>{translate("resources.tags.dialog.preview")}</Label>
          {/* Live preview: the same chip as the records, from the current name and colour. */}
          <div data-slot="tag-preview">
            <TagLabel
              name={
                newTagName.trim() ||
                translate("resources.tags.dialog.preview_empty")
              }
              color={newTagColor}
              className={cn(
                "inline-block max-w-full truncate align-top",
                !newTagName.trim() && "opacity-60",
              )}
            />
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-4">
        {onCancel && (
          <IconAction
            action="cancel"
            label={cancelLabel ?? translate("ra.action.cancel")}
            onClick={onCancel}
            disabled={isSubmitting}
          />
        )}
        <IconAction
          action="save"
          type="submit"
          variant="outline"
          label={translate("ra.action.save")}
          disabled={isSubmitting || !newTagName.trim()}
        />
      </div>
    </form>
  );
}
