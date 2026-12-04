import { useTranslate } from "ra-core";

import { Skeleton } from "@/components/ui/skeleton";

/**
 * What a page shows while it loads: a title block and four rows. It has no
 * gutter of its own (the page it stands for provides it), so the content does
 * not jump when the real page replaces it.
 */
export const PageSkeleton = () => {
  const translate = useTranslate();
  return (
    <div
      role="status"
      aria-busy="true"
      data-slot="page-skeleton"
      className="flex flex-col gap-6"
    >
      <span className="sr-only">{translate("crm.errors.loading")}</span>
      <Skeleton className="h-7 w-48 max-w-full" />
      <div className="flex flex-col gap-3">
        {[0, 1, 2, 3].map((row) => (
          <Skeleton key={row} data-row className="h-12 w-full" />
        ))}
      </div>
    </div>
  );
};
