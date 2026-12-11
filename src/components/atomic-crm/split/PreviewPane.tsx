import type { ReactNode } from "react";
import { useTranslate } from "ra-core";

import { Skeleton } from "@/components/ui/skeleton";
import { IconAction, IconActionLink } from "../misc/IconAction";

/**
 * The right pane of a split screen: a sticky bar with "open the full page"
 * and "close", then the record. It scrolls on its own below the top bar.
 */
export const PreviewPane = ({
  openTo,
  onClose,
  children,
}: {
  openTo: string;
  onClose: () => void;
  children: ReactNode;
}) => {
  const translate = useTranslate();
  return (
    <section
      data-slot="preview-pane"
      className="sticky top-4 flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-2xl border border-border/60 bg-card shadow-xs"
    >
      <div className="flex shrink-0 items-center justify-end gap-1 border-b border-border/60 bg-card/95 px-2 py-1.5 backdrop-blur">
        <IconActionLink
          action="open"
          label={translate("crm.split.open_full")}
          to={openTo}
        />
        <IconAction
          action="closePreview"
          label={translate("crm.split.close")}
          onClick={onClose}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
    </section>
  );
};

export const PreviewSkeleton = () => (
  <div aria-busy="true" className="flex flex-col gap-3">
    <Skeleton className="h-7 w-48" />
    <Skeleton className="h-24 w-full" />
    <Skeleton className="h-24 w-full" />
  </div>
);
