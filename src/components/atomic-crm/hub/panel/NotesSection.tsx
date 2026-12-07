import { NotebookText } from "lucide-react";
import { useState } from "react";
import {
  useGetList,
  useRecordContext,
  useTranslate,
  type Identifier,
} from "ra-core";

import { IconAction } from "../../misc/IconAction";
import { ICON_DELETE, ICON_EDIT } from "./rowActionClasses";
import { RelativeDate } from "../../misc/RelativeDate";
import { NoteCreateSheet } from "../../notes/NoteCreateSheet";
import { NoteEditSheet } from "../../notes/NoteEditSheet";
import type { Contact, ContactNote } from "../../types";
import { PanelEmpty, PanelSection, PanelSkeleton } from "./PanelSection";
import { useRecordDelete } from "./useRecordDelete";

/**
 * The notes of the contact, newest first, two lines each. Edit opens the note
 * form; delete shows "Note supprimée" with "Annuler" and no dialog. The "+"
 * icon opens the note form.
 */
export const NotesSection = () => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const [createOpen, setCreateOpen] = useState(false);
  const [editId, setEditId] = useState<Identifier | null>(null);
  const { remove, isHidden } = useRecordDelete(
    "contact_notes",
    "crm.hub.panel.note_deleted",
  );
  const { data: notes, isPending } = useGetList<ContactNote>(
    "contact_notes",
    {
      pagination: { page: 1, perPage: 50 },
      sort: { field: "date", order: "DESC" },
      filter: { contact_id: record?.id },
    },
    { enabled: !!record },
  );
  if (!record) return null;
  if (isPending) return <PanelSkeleton />;
  const visible = (notes ?? []).filter((note) => !isHidden(note.id));
  return (
    <PanelSection
      title={translate("crm.hub.panel.notes")}
      action={
        <IconAction
          action="add"
          label={translate("crm.hub.panel.add_note")}
          onClick={() => setCreateOpen(true)}
        />
      }
    >
      <NoteCreateSheet
        open={createOpen}
        onOpenChange={setCreateOpen}
        contact_id={record.id}
      />
      {editId != null ? (
        <NoteEditSheet
          open
          onOpenChange={(open) => {
            if (!open) setEditId(null);
          }}
          noteId={editId}
        />
      ) : null}
      {visible.length === 0 ? (
        <PanelEmpty
          icon={NotebookText}
          text={translate("crm.hub.panel.notes_empty")}
        />
      ) : (
        <ul className="flex flex-col">
          {visible.map((note) => (
            <li key={note.id} className="flex items-start">
              <div className="min-w-0 flex-1 py-2.5 text-sm md:py-1.5">
                <div className="text-muted-foreground">
                  <RelativeDate date={note.date} />
                </div>
                <p className="line-clamp-2 break-words">
                  {(note.text ?? "").replace(/\s+/g, " ").trim()}
                </p>
              </div>
              <IconAction
                action="edit"
                className={ICON_EDIT}
                label={translate("crm.hub.panel.edit_note")}
                onClick={() => setEditId(note.id)}
              />
              <IconAction
                action="trash"
                className={ICON_DELETE}
                label={translate("crm.hub.panel.delete_note")}
                onClick={() => remove(note)}
              />
            </li>
          ))}
        </ul>
      )}
    </PanelSection>
  );
};
