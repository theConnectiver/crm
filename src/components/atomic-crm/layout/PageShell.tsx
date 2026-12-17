import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The one owner of a page's gutter and width: 16 px on a phone, 24 px from
 * 768 px, content at most `--content-max` (1280 px) wide (720 px for a form). Screens put their
 * title and content inside it and set no padding or max width of their own.
 */
export const PageShell = ({
  children,
  width = "default",
  className,
}: {
  children: ReactNode;
  width?: "default" | "form";
  className?: string;
}) => (
  <div
    data-slot="page-shell"
    className={cn(
      "w-full px-4 md:px-6",
      width === "form" ? "max-w-[720px]" : "max-w-[var(--content-max)]",
      className,
    )}
  >
    {children}
  </div>
);
