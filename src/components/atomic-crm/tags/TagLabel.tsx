import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

type TagLabelProps = Omit<ComponentProps<"span">, "children" | "color"> & {
  name: string;
  color: string;
  children?: ReactNode;
};

/**
 * The one drawing of a tag: its colour behind black text. The tags page, the
 * chip of a contact record and the form preview all render it, so a colour
 * looks the same everywhere.
 */
export function TagLabel({
  name,
  color,
  className,
  style,
  children,
  ...rest
}: TagLabelProps) {
  return (
    <span
      data-slot="tag-label"
      {...rest}
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-4 py-2 text-sm text-black md:px-2 md:py-1 md:text-xs",
        className,
      )}
      style={{ ...style, backgroundColor: color }}
    >
      {name}
      {children}
    </span>
  );
}
