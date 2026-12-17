import { useTranslate } from "ra-core";

import { Input } from "@/components/ui/input";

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
