import { useTranslate } from "ra-core";
import { Checkbox } from "../Checkbox";
import { IconAction } from "../../misc/IconAction";
import { NO_FILTERS, type ListFilters } from "../list/filterMessages";
import { paneControlFocus } from "../paneFocus";

const field =
  "min-h-10 w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:underline max-md:min-h-11";

/** Filters run by the server on the whole folder: sender, subject, attachment, starred, dates. */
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
      <label
        className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm"
        title={translate("crm.mail.filters.attachment")}
      >
        <Checkbox
          checked={filters.withAttachment}
          onChange={(event) =>
            onChange({ ...filters, withAttachment: event.target.checked })
          }
        />
        {translate("crm.mail.filters.attachment")}
      </label>
      <label
        className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm"
        title={translate("crm.mail.filters.starred")}
      >
        <Checkbox
          checked={filters.starred}
          onChange={(event) =>
            onChange({ ...filters, starred: event.target.checked })
          }
        />
        {translate("crm.mail.filters.starred")}
      </label>
      <div className="grid grid-cols-2 gap-2.5 max-[360px]:grid-cols-1">
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">
          {translate("crm.mail.filters.after")}
          <input
            type="date"
            className={field}
            title={translate("crm.mail.filters.after_hint")}
            value={filters.after}
            max={filters.before || undefined}
            onChange={(event) =>
              onChange({ ...filters, after: event.target.value })
            }
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">
          {translate("crm.mail.filters.before")}
          <input
            type="date"
            className={field}
            title={translate("crm.mail.filters.before_hint")}
            value={filters.before}
            min={filters.after || undefined}
            onChange={(event) =>
              onChange({ ...filters, before: event.target.value })
            }
          />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        {translate("crm.mail.filters.scope")}
      </p>
      <div>
        <IconAction
          action="resetFilters"
          label={translate("crm.mail.filters.reset")}
          className={paneControlFocus}
          onClick={() =>
            onChange({ ...NO_FILTERS, unreadOnly: filters.unreadOnly })
          }
        />
      </div>
    </div>
  );
};
