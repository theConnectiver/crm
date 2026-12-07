import { Search } from "lucide-react";
import { useTranslate } from "ra-core";
import { useId, useState } from "react";

/**
 * Full-text search of the mailbox. Enter runs it; emptying the field clears it.
 * The field box (one surface) shows keyboard focus; the pane shows none.
 */
export const SearchBox = ({
  value,
  onSearch,
}: {
  value: string;
  onSearch: (q: string) => void;
}) => {
  const translate = useTranslate();
  const id = useId();
  const [draft, setDraft] = useState(value);
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(draft.trim());
      }}
    >
      <label
        htmlFor={id}
        className="flex min-h-10 items-center gap-2 rounded-[10px] border bg-sub/60 px-3 transition-shadow duration-[var(--dur-fast)] focus-within:bg-card focus-within:shadow-xs text-muted-foreground focus-within:outline-2 focus-within:outline-ring max-md:min-h-11"
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="sr-only">{translate("crm.mail.search.label")}</span>
        <input
          id={id}
          type="search"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (event.target.value === "") onSearch("");
          }}
          placeholder={translate("crm.mail.list.search_scope")}
          className="min-h-9 min-w-0 flex-1 max-md:min-h-11 bg-transparent text-sm text-foreground outline-none"
        />
      </label>
    </form>
  );
};
