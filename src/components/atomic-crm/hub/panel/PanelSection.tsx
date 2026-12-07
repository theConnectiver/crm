import { useId, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";

/**
 * One section of the side panel (and of a phone tab): a heading, at most one
 * "+" icon on the right (`action`) and the content under a 1 px rule. No frame,
 * no box inside a box.
 */
export const PanelSection = ({
  title,
  action,
  children,
}: {
  title: string;
  /** The "+" icon of the section: an `IconAction` or an `IconActionLink`. */
  action?: ReactNode;
  children: ReactNode;
}) => {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      data-slot="panel-section"
      className="rounded-2xl border border-border/60 bg-background p-4 shadow-xs"
    >
      <div className="flex min-h-8 items-center justify-between max-md:min-h-11">
        <h2 id={headingId} className="text-sm font-semibold tracking-tight">
          {title}
        </h2>
        {action}
      </div>
      <div className="mt-1 flex flex-col">{children}</div>
    </section>
  );
};

/** The empty state of a section: a small tinted chip and one quiet line. */
export const PanelEmpty = ({
  text,
  icon: Icon,
}: {
  text: string;
  icon?: LucideIcon;
}) => (
  <div
    data-slot="panel-empty"
    className="flex items-center gap-3 rounded-xl bg-sub px-3 py-3 text-sm text-muted-foreground"
  >
    {Icon ? (
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-strong">
        <Icon aria-hidden="true" className="size-4" />
      </span>
    ) : null}
    <p className="min-w-0 text-pretty">{text}</p>
  </div>
);

/** Placeholder lines while a section loads. */
export const PanelSkeleton = () => (
  <div
    data-slot="panel-skeleton"
    aria-hidden="true"
    className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-background p-4 shadow-xs"
  >
    <Skeleton className="h-4 w-24" />
    <Skeleton className="h-4 w-full" />
    <Skeleton className="h-4 w-2/3" />
  </div>
);
