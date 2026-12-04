import {
  InfiniteListBase,
  useGetList,
  useRecordContext,
  useTranslate,
} from "ra-core";
import { Link } from "react-router";
import { Briefcase, FileText } from "lucide-react";

import { useIsMobile } from "@/hooks/use-mobile";
import { ContactTasksList } from "../contacts/ContactTasksList";
import { findDealLabel } from "../deals/dealUtils";
import { useDealStages } from "../deals/useDealPipeline";
import { EmptyState } from "../misc/EmptyState";
import { NoteAttachments } from "../notes/NoteAttachments";
import { NoteCreate, NotesIterator, NotesIteratorMobile } from "../notes";
import type { Contact, ContactNote, Deal } from "../types";

/**
 * Interim slot contents: the components the contact page already used, shown
 * in the slots of the hub until the parcels that own each slot replace them
 * (see `hubSlots.ts`). Nothing here is new behaviour.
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

export const InterimDealsSlot = () => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const { stages } = useDealStages();
  const { data: deals, isPending } = useGetList<Deal>(
    "deals",
    {
      pagination: { page: 1, perPage: 100 },
      sort: { field: "updated_at", order: "DESC" },
      filter: { "contact_ids@cs": `{${record?.id}}` },
    },
    { enabled: !!record },
  );
  if (!record || isPending) return null;
  if (!deals?.length) {
    return (
      <EmptyState icon={Briefcase} title={translate("crm.hub.deals_empty")} />
    );
  }
  return (
    <ul className="flex flex-col">
      {deals.map((deal) => (
        <li key={deal.id}>
          <Link
            to={`/deals/${deal.id}/show`}
            className="flex min-h-11 flex-col justify-center gap-0.5 rounded-md px-2 py-1 text-sm hover:bg-muted"
          >
            <span className="font-medium">{deal.name}</span>
            <span className="text-muted-foreground">
              {findDealLabel(stages, deal.stage)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
};

/** The add-task icon lives in the hub header, so the list carries none. */
export const InterimTasksSlot = () => <ContactTasksList withAdd={false} />;

export const InterimFilesSlot = () => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const { data: notes, isPending } = useGetList<ContactNote>(
    "contact_notes",
    {
      pagination: { page: 1, perPage: 1000 },
      sort: NOTES_SORT,
      filter: { contact_id: record?.id },
    },
    { enabled: !!record },
  );
  if (!record || isPending) return null;
  const withFiles = (notes ?? []).filter((note) => note.attachments?.length);
  if (!withFiles.length) {
    return (
      <EmptyState icon={FileText} title={translate("crm.hub.files_empty")} />
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {withFiles.map((note) => (
        <NoteAttachments key={note.id} note={note} />
      ))}
    </div>
  );
};
