import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * The native check box, drawn as before (20 px), with a 44 px active zone
 * below 768 px: an invisible square under the box, so a press next to it
 * toggles it too. Put it inside a `label`: the zone is part of that label.
 */
export const Checkbox = ({
  className,
  ...rest
}: Omit<ComponentProps<"input">, "type">) => (
  <span className="relative inline-flex size-5 shrink-0">
    <span
      aria-hidden="true"
      data-checkbox-zone=""
      className="absolute top-1/2 left-1/2 hidden size-11 -translate-x-1/2 -translate-y-1/2 max-md:block"
    />
    <input
      type="checkbox"
      className={cn("relative size-5 accent-primary outline-none", className)}
      {...rest}
    />
  </span>
);
