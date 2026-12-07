import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "ra-core";
import { OpenPersonAction } from "../../misc/PersonLink";
import { paneControlFocus } from "../paneFocus";
import { AddSenderToContacts } from "./AddSenderToContacts";
import { DealFromMail } from "./DealFromMail";
import { EventFromMail } from "./EventFromMail";
import { NoteFromMail } from "./NoteFromMail";
import { TaskFromMail } from "./TaskFromMail";
import {
  createReaderApi,
  type ReaderAddress,
  type ReaderApi,
} from "./readerApi";

const defaultApi = createReaderApi();

/**
 * The icons that act on the sender of a message: profile, add to contacts,
 * task, note, event, deal. One icon = one button with its tooltip.
 */
export const SenderActions = ({
  accountId,
  messageId,
  sender,
  api = defaultApi,
}: {
  accountId: string;
  messageId: string;
  sender: ReaderAddress | undefined;
  api?: ReaderApi;
}) => {
  const translate = useTranslate();
  return (
    <>
      {sender ? (
        <OpenPersonAction
          email={sender.email}
          label={translate("crm.hub.open_person", {
            name: sender.name?.trim() || sender.email,
          })}
          className={paneControlFocus}
        />
      ) : null}
      {sender ? <AddSenderToContacts sender={sender} /> : null}
      <TaskFromMail accountId={accountId} messageId={messageId} api={api} />
      <NoteFromMail accountId={accountId} messageId={messageId} api={api} />
      <EventFromMail accountId={accountId} messageId={messageId} />
      <DealFromMail accountId={accountId} messageId={messageId} api={api} />
    </>
  );
};

/**
 * The same icons in the top bar of the reading pane (computer widths). The
 * message is read with the query the reader uses, so it is fetched once.
 */
export const BarSenderActions = ({
  accountId,
  messageId,
  api = defaultApi,
}: {
  accountId: string;
  messageId: string;
  api?: ReaderApi;
}) => {
  const content = useQuery({
    queryKey: ["mail", accountId, "content", messageId, false],
    queryFn: () => api.getContent(accountId, messageId, { showImages: false }),
  });
  if (!content.data) return null;
  return (
    <SenderActions
      accountId={accountId}
      messageId={messageId}
      sender={content.data.from[0]}
      api={api}
    />
  );
};
