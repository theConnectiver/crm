import { useTranslate } from "ra-core";
import { Button } from "@/components/ui/button";
import { NO_FILTERS, type ListFilters } from "../list/filterMessages";
import { paneControlFocus } from "../paneFocus";

const field =
  "min-h-10 w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:underline max-md:min-h-11";

/** Filters on the messages shown: sender, subject, attachment. */
export const AdvancedSearch = ({
  filters,
  onChange,
}: {
  filters: ListFilters;
  onChange: (next: ListFilters) => void;
}) => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col gap-2.5 border-t pt-3">
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        {translate("crm.mail.filters.from")}
        <input
          className={field}
          value={filters.from}
          placeholder={translate("crm.mail.filters.from_hint")}
          onChange={(event) =>
            onChange({ ...filters, from: event.target.value })
          }
        />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        {translate("crm.mail.filters.subject")}
        <input
          className={field}
          value={filters.subject}
          placeholder={translate("crm.mail.filters.subject_hint")}
          onChange={(event) =>
            onChange({ ...filters, subject: event.target.value })
          }
        />
      </label>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
        <input
          type="checkbox"
          className="size-5 accent-primary"
          checked={filters.withAttachment}
          onChange={(event) =>
            onChange({ ...filters, withAttachment: event.target.checked })
          }
        />
        {translate("crm.mail.filters.attachment")}
      </label>
      <p className="text-xs text-muted-foreground">
        {translate("crm.mail.filters.scope")}
      </p>
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={`max-md:h-11 ${paneControlFocus}`}
          onClick={() =>
            onChange({ ...NO_FILTERS, unreadOnly: filters.unreadOnly })
          }
        >
          {translate("crm.mail.filters.reset")}
        </Button>
      </div>
    </div>
  );
};
