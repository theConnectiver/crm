import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";
import { getTagBackgroundColor, getTagTextColor } from "./colors";

type TagLabelProps = Omit<ComponentProps<"span">, "children" | "color"> & {
  name: string;
  color?: string | null;
  children?: ReactNode;
};

/**
 * The one drawing of a tag: its colour behind computed black or white text. The
 * tags page, the chip of a contact record and the form preview all render it,
 * so a colour looks the same everywhere.
 */
export function TagLabel({
  name,
  color,
  className,
  style,
  children,
  title,
  ...rest
}: TagLabelProps) {
  return (
    <span
      data-slot="tag-label"
      {...rest}
      title={title ?? name}
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-4 py-2 text-sm md:px-2 md:py-1 md:text-xs",
        className,
      )}
      style={{
        ...style,
        backgroundColor: getTagBackgroundColor(color),
        color: getTagTextColor(color),
      }}
    >
      <span className="truncate">{name}</span>
      {children}
    </span>
  );
}
