import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";

import { IconAction } from "./IconAction";

/**
 * What a screen shows when there is nothing to list: a 48 px tinted icon chip, a title and,
 * when a next step exists, one icon action. The caller passes the icon of its
 * own screen (the navigation icon), never an action icon.
 */
export const EmptyState = ({
  icon: Icon,
  title,
  headingLevel = 2,
  hint,
  action,
}: {
  icon: LucideIcon;
  title: string;
  /** Level of the title heading: 2 by default, 1 on a screen with no other title, 3 inside a section that already has an h2. */
  headingLevel?: 1 | 2 | 3 | 4;
  /** One calm line under the title that says what will appear here. */
  hint?: string;
  action?: Pick<
    ComponentProps<typeof IconAction>,
    "action" | "label" | "onClick" | "variant"
  >;
}) => {
  const Heading = `h${headingLevel}` as const;
  return (
    <div
      data-slot="empty-state"
      className="flex flex-col items-center gap-3 px-4 py-12 text-center max-md:py-8"
    >
      <span
        data-slot="empty-icon"
        className="flex size-12 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong"
      >
        <Icon aria-hidden="true" className="size-6" />
      </span>
      <Heading className="max-w-xs text-base font-medium text-pretty">
        {title}
      </Heading>
      {hint ? (
        <p className="max-w-xs text-sm text-muted-foreground text-pretty">
          {hint}
        </p>
      ) : null}
      {action ? <IconAction variant="outline" {...action} /> : null}
    </div>
  );
};
