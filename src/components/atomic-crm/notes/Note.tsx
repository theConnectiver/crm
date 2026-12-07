import {
  Form,
  useDelete,
  useNotify,
  useResourceContext,
  useTranslate,
  useUpdate,
} from "ra-core";
import { useEffect, useRef, useState } from "react";
import type { FieldValues, SubmitHandler } from "react-hook-form";
import { ReferenceField } from "@/components/admin/reference-field";
import { IconAction } from "../misc/IconAction";
import { cn } from "@/lib/utils";

import { CompanyAvatar } from "../companies/CompanyAvatar";
import { Markdown } from "../misc/Markdown";
import { RelativeDate } from "../misc/RelativeDate";
import { Status } from "../misc/Status";
import type { ContactNote, DealNote } from "../types";
import { NoteAttachments } from "./NoteAttachments";
import { NoteMailOrigin } from "./NoteMailOrigin";
import { NoteInputs } from "./NoteInputs";
import { useNoteAuthor } from "./useNoteAuthor";

export const Note = ({
  showStatus,
  note,
  isCompact,
}: {
  showStatus?: boolean;
  note: DealNote | ContactNote;
  isCompact?: boolean;
}) => {
  const [isHover, setHover] = useState(false);
  const [isEditing, setEditing] = useState(false);
  const [isExpanded, setExpanded] = useState(false);
  const [isTruncated, setTruncated] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const resource = useResourceContext();
  const notify = useNotify();
  const translate = useTranslate();
  const { isCurrentUser, isResolving, name: salesName } = useNoteAuthor(note);

  const isCollapsedCompact = isCompact && !isExpanded;

  useEffect(() => {
    const el = contentRef.current;
    if (el && !isExpanded) {
      setTruncated(el.scrollHeight > el.clientHeight);
    }
  }, [note.text, isCompact, isExpanded]);

  const [update, { isPending }] = useUpdate();

  const [deleteNote] = useDelete(resource, undefined, {
    mutationMode: "undoable",
    onSuccess: () => {
      notify("resources.notes.deleted", {
        type: "info",
        undoable: true,
        messageArgs: {
          _: "Note deleted",
        },
      });
    },
  });

  const handleDelete = () => {
    deleteNote(resource, { id: note.id, previousData: note });
  };

  const handleEnterEditMode = () => {
    setEditing(!isEditing);
  };

  const handleCancelEdit = () => {
    setEditing(false);
    setHover(false);
  };

  const handleNoteUpdate: SubmitHandler<FieldValues> = (values) => {
    update(
      resource,
      { id: note.id, data: values, previousData: note },
      {
        onSuccess: () => {
          setEditing(false);
          setHover(false);
        },
      },
    );
  };

  const content = (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      data-slot="note"
      className="group/note mb-3 rounded-2xl border border-border/60 bg-background p-4 shadow-xs"
    >
      <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1">
        <ReferenceField source="company_id" reference="companies" link="show">
          <CompanyAvatar width={20} height={20} />
        </ReferenceField>
        <div className="inline-flex h-full items-center text-sm font-medium text-foreground">
          {!isResolving &&
            translate(
              isCurrentUser
                ? "resources.notes.you_added"
                : "resources.notes.author_added",
              { name: salesName },
            )}{" "}
          {showStatus && note.status && (
            <Status className="ml-2" status={note.status} />
          )}
        </div>
        {resource === "contact_notes" && typeof note.id === "number" ? (
          <NoteMailOrigin noteId={note.id} />
        ) : null}
        <span
          className={cn(
            "max-md:visible md:focus-within:visible",
            isHover ? "visible" : "md:invisible",
          )}
        >
          <IconAction
            action="edit"
            label={translate("resources.notes.action.edit")}
            onClick={handleEnterEditMode}
          />
          <IconAction
            action="trash"
            tone="danger"
            label={translate("resources.notes.action.delete")}
            onClick={handleDelete}
          />
        </span>
        <div className="flex-1"></div>
        <span className="text-xs text-muted-foreground">
          <RelativeDate date={note.date} />
        </span>
      </div>
      {isEditing ? (
        <Form onSubmit={handleNoteUpdate} record={note} className="mt-1">
          <NoteInputs showStatus={showStatus} />
          <div className="flex justify-end mt-2 space-x-4">
            <IconAction
              action="cancel"
              label={translate("ra.action.cancel")}
              onClick={handleCancelEdit}
            />
            <IconAction
              action="save"
              variant="default"
              type="submit"
              label={translate("resources.notes.action.update")}
              disabled={isPending}
            />
          </div>
        </Form>
      ) : (
        <div className="pt-3 text-sm max-w-150">
          {note.text &&
            (isCollapsedCompact ? (
              <p ref={contentRef} className="line-clamp-2">
                {note.text.replace(/\s+/g, " ").trim()}
              </p>
            ) : (
              <div
                ref={contentRef}
                className={cn("overflow-hidden", !isExpanded && "max-h-[70vh]")}
              >
                <Markdown>{note.text}</Markdown>
              </div>
            ))}
          {(isTruncated || (isCollapsedCompact && note.attachments)) && (
            <IconAction
              action={isExpanded ? "collapse" : "expand"}
              label={
                isExpanded
                  ? translate("crm.common.show_less")
                  : translate("crm.common.read_more")
              }
              aria-expanded={isExpanded}
              onClick={(e) => {
                e.stopPropagation();
                setExpanded(!isExpanded);
              }}
            />
          )}

          {note.attachments && !isCollapsedCompact && (
            <NoteAttachments note={note} />
          )}
        </div>
      )}
    </div>
  );

  return content;
};
