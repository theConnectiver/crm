import { InfiniteListBase, useRecordContext, useTranslate } from "ra-core";

import { useIsMobile } from "@/hooks/use-mobile";
import { NoteCreate, NotesIterator, NotesIteratorMobile } from "../notes";
import type { Contact } from "../types";

/**
 * Interim slot content: the notes the contact page already showed, in the
 * thread slot of the hub until the timeline replaces it (see `hubSlots.ts`).
 * Nothing here is new behaviour.
 */

const NOTES_SORT = { field: "date", order: "DESC" } as const;

export const InterimThreadSlot = () => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const isMobile = useIsMobile();
  if (!record) return null;
  return (
    <InfiniteListBase
      resource="contact_notes"
      filter={{ contact_id: record.id }}
      sort={NOTES_SORT}
      perPage={25}
      disableSyncWithLocation
      storeKey={false}
      empty={
        isMobile ? (
          <p className="py-8 text-center text-muted-foreground">
            {translate("resources.notes.empty")}
          </p>
        ) : (
          <NoteCreate reference="contacts" showStatus className="mt-4" />
        )
      }
      {...(isMobile
        ? {
            loading: false,
            error: false,
            queryOptions: {
              // The error case is handled by NotesIteratorMobile.
              onError: () => {},
            },
          }
        : {})}
    >
      {isMobile ? (
        <NotesIteratorMobile contactId={record.id} showStatus />
      ) : (
        <NotesIterator reference="contacts" showStatus />
      )}
    </InfiniteListBase>
  );
};
