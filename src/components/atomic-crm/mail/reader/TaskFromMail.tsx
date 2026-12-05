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
 * One icon: a task from the open mail. The text is the subject, the owner the
 * current user (the server's default), the contact the sender (a card is made
 * first when none holds the address), no due date. A link between the mail and
 * the task is stored. The notice offers "Annuler", which removes the task, the
 * link and a card this action created. No confirmation dialog.
 */
export const TaskFromMail = ({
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
    for (const key of ["tasks", "contacts", "contacts-module"])
      void queryClient.invalidateQueries({ queryKey: [key] });
  };

  const create = async () => {
    const message = content.data;
    const sender = message?.from[0];
    if (inFlight.current || !message || !sender) return;
    inFlight.current = true;
    setPending(true);
    const made: { contact?: number; task?: number; link?: number } = {};
    const undo = async () => {
      try {
        if (made.link !== undefined)
          await linksApi.remove(accountId, made.link);
        if (made.task !== undefined)
          await dataProvider.delete("tasks", { id: made.task });
        if (made.contact !== undefined)
          await dataProvider.deleteContactIfUnused(made.contact);
      } catch {
        notify("crm.mail_reader.task_error", { type: "error" });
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
      const { data: task } = await dataProvider.create("tasks", {
        data: {
          contact_id: contactId,
          text:
            message.subject.trim() ||
            translate("crm.mail_reader.task_default_text"),
        },
      });
      made.task = task.id as number;
      const link = await linksApi.create(accountId, {
        messageId,
        threadId: message.threadId,
        entityType: "task",
        entityId: made.task,
      });
      made.link = link.id;
    } catch {
      await undo();
      notify("crm.mail_reader.task_error", { type: "error" });
      inFlight.current = false;
      setPending(false);
      return;
    }
    refresh();
    addUndoable(({ isUndo }) => {
      if (isUndo) void undo();
    });
    notify("crm.mail_reader.task_created", { undoable: true });
    inFlight.current = false;
    setPending(false);
  };

  return (
    <IconAction
      action="taskFromMail"
      label={translate("crm.mail_reader.create_task")}
      disabled={pending || !content.data?.from[0]}
      className={paneControlFocus}
      onClick={() => void create()}
    />
  );
};
