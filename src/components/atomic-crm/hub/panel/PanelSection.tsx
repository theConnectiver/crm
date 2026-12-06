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
      className="border-t py-3 first:border-t-0 first:pt-0"
    >
      <div className="flex min-h-8 items-center justify-between max-md:min-h-11">
        <h2 id={headingId} className="text-sm font-semibold">
          {title}
        </h2>
        {action}
      </div>
      <div className="flex flex-col">{children}</div>
    </section>
  );
};

/** The one line of an empty section. */
export const PanelEmpty = ({ text }: { text: string }) => (
  <p className="py-2 text-sm text-muted-foreground">{text}</p>
);
