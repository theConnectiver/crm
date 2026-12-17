import { useId, type ReactNode } from "react";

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

/** Final height of a section while it loads. */
export const PANEL_LOADING_HEIGHT = 120;
