import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useAddUndoableMutation,
  useDataProvider,
  useNotify,
  useTranslate,
} from "ra-core";
import { useRef, useState } from "react";
import type { CrmDataProvider } from "../../providers/types";
import { IconAction } from "../../misc/IconAction";
import { findContactIdByEmail } from "../../contactsModule/contactLookup";
import { splitSenderName } from "../../contactsModule/contactName";
import { createMailLinksApi, type MailLinksApi } from "../links/mailLinksApi";
import { paneControlFocus } from "../paneFocus";
import { createReaderApi, type ReaderApi } from "./readerApi";

const defaultReaderApi = createReaderApi();
const defaultLinksApi = createMailLinksApi();

/**
 * One icon: a note on the sender's card from the open mail. The note holds the
 * subject, the date and the sender only (never the body); the stored link
 * between the mail and the note is what opens the message, for the mailbox
 * owner alone. A card is made first when none holds the address. The notice
 * offers "Annuler", which removes the note, the link and a card this action
 * created. No confirmation dialog.
 */
export const NoteFromMail = ({
  accountId,
  messageId,
  api = defaultReaderApi,
  linksApi = defaultLinksApi,
}: {
  accountId: string;
  messageId: string;
  api?: ReaderApi;
  linksApi?: MailLinksApi;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const queryClient = useQueryClient();
  const addUndoable = useAddUndoableMutation();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  // The same query as the reader: the message is fetched once.
  const content = useQuery({
    queryKey: ["mail", accountId, "content", messageId, false],
    queryFn: () => api.getContent(accountId, messageId, { showImages: false }),
    // The reader already fetched this message: do not fetch it again on mount.
    staleTime: Infinity,
  });

  const refresh = () => {
    for (const key of [
      "contact_notes",
      "contacts",
      "contacts-module",
      "mail-note-link",
    ])
      void queryClient.invalidateQueries({ queryKey: [key] });
  };

  const create = async () => {
    const message = content.data;
    const sender = message?.from[0];
    if (inFlight.current || !message || !sender) return;
    inFlight.current = true;
    setPending(true);
    const made: { contact?: number; note?: number; link?: number } = {};
    const undo = async (silent = false) => {
      try {
        if (made.link !== undefined)
          await linksApi.remove(accountId, made.link);
        if (made.note !== undefined)
          await dataProvider.delete("contact_notes", { id: made.note });
        if (made.contact !== undefined)
          await dataProvider.deleteContactIfUnused(made.contact);
      } catch {
        if (!silent) notify("crm.mail_reader.note_error", { type: "error" });
      }
      refresh();
    };
    try {
      let contactId = await findContactIdByEmail(dataProvider, sender.email);
      if (contactId === null) {
        const { data } = await dataProvider.create("contacts", {
          data: {
            ...splitSenderName(sender),
            email_jsonb: [{ email: sender.email, type: "Work" }],
            phone_jsonb: [],
          },
        });
        contactId = data.id as number;
        made.contact = contactId;
      }
      const subject =
        message.subject.trim() ||
        translate("crm.mail_reader.note_default_subject");
      const when = (message.receivedAt ?? new Date().toISOString()).slice(
        0,
        10,
      );
      const who = sender.name?.trim()
        ? `${sender.name.trim()} <${sender.email}>`
        : sender.email;
      const { data: note } = await dataProvider.create("contact_notes", {
        data: {
          contact_id: contactId,
          text: `**${subject}**\n\n${when} - ${who}\n\n_${translate("crm.mail_reader.note_from_mail")}_`,
          date: new Date().toISOString(),
        },
      });
      made.note = note.id as number;
      const link = await linksApi.create(accountId, {
        messageId,
        threadId: message.threadId,
        entityType: "note",
        entityId: made.note,
      });
      made.link = link.id;
    } catch {
      await undo(true);
      notify("crm.mail_reader.note_error", { type: "error" });
      inFlight.current = false;
      setPending(false);
      return;
    }
    refresh();
    addUndoable(({ isUndo }) => {
      if (isUndo) void undo();
    });
    notify("crm.mail_reader.note_created", { undoable: true });
    inFlight.current = false;
    setPending(false);
  };

  return (
    <IconAction
      action="noteFromMail"
      label={translate("crm.mail_reader.create_note")}
      disabled={pending || !content.data?.from[0]}
      className={paneControlFocus}
      onClick={() => void create()}
    />
  );
};
