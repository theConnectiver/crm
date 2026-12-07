import { useLocaleState, useRecordContext, useTranslate } from "ra-core";

import { IconActionLink } from "../../misc/IconAction";
import type { Contact, ContactNote } from "../../types";
import type { CardProps, OtherItem } from "../timeline/timelineApi";
import { formatClock, formatStamp } from "../timeline/timelineFormat";
import { RecordCard } from "./RecordCard";
import { asText, useLiveRecord } from "./recordFields";

/**
 * A note of the contact as a card: three lines of plain text (never rendered as
 * Markdown or HTML) and one icon that opens the note. Only the note items of
 * the timeline reach it.
 */
export const NoteCard = ({ item }: CardProps) =>
  item.kind === "note" ? <NoteCardView item={item} /> : null;

const NoteCardView = ({ item }: { item: OtherItem }) => {
  const translate = useTranslate();
  const [locale = "fr"] = useLocaleState();
  const contact = useRecordContext<Contact>();
  const { record, gone } = useLiveRecord<ContactNote>("contact_notes", item.id);
  if (gone) return null;
  const text = (record?.text ?? asText(item.text) ?? "")
    .replace(/\s+/g, " ")
    .trim();
  const when = formatStamp(item.ts, new Date(), locale);
  return (
    <RecordCard label={translate("crm.hub.cards.note_label", { when })}>
      <div className="min-w-0 flex-1 py-2.5 md:py-1.5">
        <p className="line-clamp-3 break-words">{text}</p>
        <time
          dateTime={new Date(item.ts).toISOString()}
          className="text-xs text-muted-foreground"
        >
          {formatClock(item.ts)}
        </time>
      </div>
      {contact ? (
        <IconActionLink
          action="open"
          label={translate("crm.hub.cards.note_open")}
          to={`/contacts/${contact.id}/notes/${item.id}`}
        />
      ) : null}
    </RecordCard>
  );
};
