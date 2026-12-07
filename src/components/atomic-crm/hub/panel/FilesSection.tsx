import { Paperclip } from "lucide-react";
import { useState } from "react";
import { useGetList, useRecordContext, useTranslate } from "ra-core";

import { ActionGlyph, IconAction } from "../../misc/IconAction";
import { NoteCreateSheet } from "../../notes/NoteCreateSheet";
import type { Contact, ContactNote } from "../../types";
import { PanelEmpty, PanelSection, PanelSkeleton } from "./PanelSection";

/**
 * The files attached to the notes of the contact, one link per file. The "+"
 * icon opens the note form, where a file is attached.
 */
export const FilesSection = () => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const [noteOpen, setNoteOpen] = useState(false);
  const { data: notes, isPending } = useGetList<ContactNote>(
    "contact_notes",
    {
      pagination: { page: 1, perPage: 1000 },
      sort: { field: "date", order: "DESC" },
      filter: { contact_id: record?.id },
    },
    { enabled: !!record },
  );
  if (!record) return null;
  if (isPending) return <PanelSkeleton />;
  const files = (notes ?? []).flatMap((note) =>
    (note.attachments ?? []).map((attachment, index) => ({
      key: `${note.id}-${index}`,
      attachment,
    })),
  );
  return (
    <PanelSection
      title={translate("crm.hub.tabs.files")}
      action={
        <IconAction
          action="add"
          label={translate("crm.hub.panel.add_file")}
          onClick={() => setNoteOpen(true)}
        />
      }
    >
      <NoteCreateSheet
        open={noteOpen}
        onOpenChange={setNoteOpen}
        contact_id={record.id}
      />
      {files.length === 0 ? (
        <PanelEmpty icon={Paperclip} text={translate("crm.hub.files_empty")} />
      ) : (
        <ul className="flex flex-col">
          {files.map(({ key, attachment }) => (
            <li key={key}>
              <a
                href={attachment.src}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-11 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted md:min-h-8"
              >
                <ActionGlyph action="attach" className="size-4 shrink-0" />
                <span className="truncate">{attachment.title}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </PanelSection>
  );
};
