import { Translate } from "ra-core";
import { useId, type ReactNode } from "react";

export const FilterCategory = ({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children?: ReactNode;
}) => {
  const headingId = useId();
  return (
    <div className="flex flex-col gap-2">
      <h3
        id={headingId}
        className="flex flex-row items-center gap-2 text-xs font-semibold text-muted-foreground [&>svg]:size-4"
      >
        {icon}
        <Translate i18nKey={label} />
      </h3>
      <div
        role="group"
        aria-labelledby={headingId}
        className="flex md:flex-col flex-wrap items-start pl-4"
      >
        {children}
      </div>
    </div>
  );
};
