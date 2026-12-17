import { useTranslate } from "ra-core";

import { Input } from "@/components/ui/input";

/** Tells the user the tag list was cut off by the fetch cap. */
export const TagLimitHint = ({
  total,
  returned,
}: {
  total: number | undefined;
  returned: number | undefined;
}) => {
  const translate = useTranslate();
  if (returned === undefined || total === undefined || total <= returned)
    return null;
  return (
    <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
      {translate("resources.tags.action.limit_hint", { count: returned })}
    </p>
  );
};

export const TagSearchInput = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) => {
  const translate = useTranslate();
  const label = translate("resources.tags.action.filter");
  return (
    <Input
      type="search"
      value={value}
      aria-label={label}
      placeholder={label}
      className="h-8 mb-1"
      onChange={(event) => onChange(event.target.value)}
      // Keep dropdown typeahead from stealing the keystrokes.
      onKeyDown={(event) => event.stopPropagation()}
    />
  );
};
