import { useTranslate } from "ra-core";
import { useId, useState } from "react";

/** Full-text search of the mailbox. Enter runs it; emptying the field clears it. */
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
      className="flex flex-col gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(draft.trim());
      }}
    >
      <label htmlFor={id} className="text-sm font-medium">
        {translate("crm.mail.search.label")}
      </label>
      <input
        id={id}
        type="search"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          if (event.target.value === "") onSearch("");
        }}
        placeholder={translate("crm.mail.search.hint")}
        className="w-full bg-transparent text-sm outline-none"
      />
    </form>
  );
};
