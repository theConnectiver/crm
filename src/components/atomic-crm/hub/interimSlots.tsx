import { InfiniteListBase, useRecordContext, useTranslate } from "ra-core";

import { NotebookText } from "lucide-react";

import { useIsMobile } from "@/hooks/use-mobile";
import { NoteCreate, NotesIterator, NotesIteratorMobile } from "../notes";
import { EmptyState } from "../misc/EmptyState";
import type { Contact } from "../types";
import { Timeline } from "./timeline/Timeline";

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
          <EmptyState
            icon={NotebookText}
            title={translate("resources.notes.empty")}
          />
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

/**
 * The thread slot until HUB-18: the timeline, then the notes list the contact
 * page already showed (notes are the only place a phone shows them, and the
 * note e2e specs read them here). HUB-18 draws notes as cards, deletes this
 * wrapper and points `hubSlots.ts` at `Timeline` again.
 */
export const TimelineWithNotes = () => (
  <div className="flex flex-col gap-4">
    <Timeline />
    <InterimThreadSlot />
  </div>
);
