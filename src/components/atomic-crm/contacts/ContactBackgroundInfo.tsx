import {
  useLocaleState,
  useRecordContext,
  useTranslate,
  WithRecord,
} from "ra-core";
import { TextField } from "@/components/admin/text-field";
import { formatLocalizedDate } from "../misc/RelativeDate";
import type { Contact, Ownership } from "../types";
import { OwnershipLine } from "../ownership/OwnershipFilters";

export const ContactBackgroundInfo = () => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const [locale = "fr"] = useLocaleState();
  if (!record) return null;

  const formattedLastSeen = record.last_seen
    ? formatLocalizedDate(record.last_seen, locale)
    : "";
  // A record without a date has no "added on" line: never "1 January 1970".
  const formattedFirstSeen = record.first_seen
    ? formatLocalizedDate(record.first_seen, locale)
    : "";

  return (
    <div className="flex flex-col gap-0.5">
      <WithRecord<Contact>
        render={(record) =>
          record?.background ? (
            <div className="pb-2 text-sm leading-relaxed text-foreground">
              <TextField source="background" record={record} />
            </div>
          ) : null
        }
      />
      <OwnershipLine
        ownedByKey="crm.contact_records.managed_by"
        className="text-sm text-muted-foreground md:py-0.5"
        ownerEmail={(record as Contact & Ownership).owner_email}
        organizationName={(record as Contact & Ownership).organization_name}
        isDraft={(record as Contact & Ownership).is_draft === 1}
      />
      {formattedFirstSeen ? (
        <div className="text-muted-foreground tabular-nums md:py-0.5">
          <span className="text-sm">
            {translate("resources.contacts.background.added_on", {
              date: formattedFirstSeen,
            })}
          </span>
        </div>
      ) : null}

      {formattedLastSeen ? (
        <div className="text-muted-foreground tabular-nums md:py-0.5">
          <span className="text-sm">
            {translate("resources.contacts.background.last_activity_on", {
              date: formattedLastSeen,
            })}
          </span>
        </div>
      ) : null}
    </div>
  );
};
