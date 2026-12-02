import { FilterLiveForm, useInput, useTranslate } from "ra-core";
import { Search } from "lucide-react";
import { useId } from "react";

const SearchInput = () => {
  const translate = useTranslate();
  const id = useId();
  const { field } = useInput({ source: "q" });
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {translate("crm.contact_records.search_label")}
      </label>
      {/* The container carries the single focus outline, never the field. */}
      <div
        data-testid="contact-search"
        className="flex min-h-11 items-center gap-2 rounded-md border border-input px-3 text-muted-foreground outline-0 focus-within:outline-2 focus-within:outline-ring"
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <input
          {...field}
          id={id}
          type="search"
          value={field.value ?? ""}
          placeholder={translate("crm.contact_records.search_hint")}
          className="min-h-11 w-full bg-transparent text-sm text-foreground outline-none"
        />
      </div>
    </div>
  );
};

/** Name search of the contact list: a live filter on `q`, on one surface. */
export const ContactSearchField = () => (
  <FilterLiveForm>
    <SearchInput />
  </FilterLiveForm>
);
