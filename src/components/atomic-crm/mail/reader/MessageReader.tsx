import { useQuery } from "@tanstack/react-query";
import { useLocaleState, useTranslate } from "ra-core";
import { Fragment, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar } from "../../contactsModule/Avatar";
import { ActionGlyph, IconAction } from "../../misc/IconAction";
import { OpenPersonAction, PersonLink } from "../../misc/PersonLink";
import { paneControlFocus } from "../paneFocus";
import { AddSenderToContacts } from "./AddSenderToContacts";
import { ReaderCards } from "./cards/ReaderCards";
import { DealFromMail } from "./DealFromMail";
import { EventFromMail } from "./EventFromMail";
import { NoteFromMail } from "./NoteFromMail";
import { TaskFromMail } from "./TaskFromMail";
import {
  blobPath,
  createReaderApi,
  type ReaderAddress,
  type ReaderApi,
} from "./readerApi";

const defaultApi = createReaderApi();

/**
 * Frame rights: no script, no same-origin access. Links open in a new tab
 * (`allow-popups`) that is not sandboxed itself. The document inside carries its
 * own CSP, so even a frame without these limits could not fetch or run anything.
 */
export const FRAME_SANDBOX = "allow-popups allow-popups-to-escape-sandbox";

const person = ({ name, email }: ReaderAddress) =>
  name ? `${name} <${email}>` : email;
const people = (list: ReaderAddress[]) => list.map(person).join(", ");

const size = (bytes: number) =>
  bytes < 1024
    ? `${bytes} o`
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} Ko`
      : `${(bytes / 1024 / 1024).toFixed(1)} Mo`;

/**
 * One message, read safely: the server sends a sanitized document that is shown
 * in a sandboxed frame; remote images stay replaced by markers until the reader
 * asks for them, for this message only. Mount it with a `key` of the message id
 * so the choice never carries over to another message.
 *
 * Top to bottom: the header (subject unless the thread draws it, sender, date,
 * recipients, then the icons that act on the sender), the attachments as chips,
 * the one-line remote-image notice, the cards, the body.
 */
export const MessageReader = ({
  accountId,
  messageId,
  showSubject = true,
  api = defaultApi,
}: {
  accountId: string;
  messageId: string;
  /** False inside a thread: the thread view draws the subject once, above the rows. */
  showSubject?: boolean;
  api?: ReaderApi;
}) => {
  const translate = useTranslate();
  const [locale] = useLocaleState();
  const [showImages, setShowImages] = useState(false);

  const content = useQuery({
    queryKey: ["mail", accountId, "content", messageId, showImages],
    queryFn: () => api.getContent(accountId, messageId, { showImages }),
    // The remote images load only when the document is fetched with the flag:
    // never keep one around, never share it with another message.
    gcTime: showImages ? 0 : undefined,
    placeholderData: (previous) => previous,
  });

  if (content.isError) {
    return <p role="alert">{translate("crm.mail_reader.error")}</p>;
  }
  const message = content.data;
  if (!message) {
    return (
      <div role="status" aria-busy="true" className="flex flex-col gap-4">
        <span className="sr-only">{translate("crm.mail_reader.loading")}</span>
        <Skeleton className="h-7 w-2/3" />
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const date = message.receivedAt
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(message.receivedAt))
    : null;
  const files = message.attachments.filter((a) => !a.inline);
  const sender = message.from[0];

  return (
    <article
      aria-label={message.subject || translate("crm.mail_reader.no_subject")}
      className="flex flex-col gap-4"
    >
      <header className="flex flex-col gap-1.5 border-b border-border/60 pb-4 text-sm">
        {showSubject ? (
          <h2 className="text-2xl leading-tight font-semibold tracking-[-0.02em] text-pretty">
            {message.subject || translate("crm.mail_reader.no_subject")}
          </h2>
        ) : null}
        <p className="flex items-center gap-3">
          <Avatar name={sender?.name || sender?.email || ""} />
          <span className="min-w-0">
            <span className="text-muted-foreground">
              {translate("crm.mail_reader.from")}{" "}
            </span>
            {message.from.map((address, index) => (
              <Fragment key={`${address.email}-${index}`}>
                {index > 0 ? ", " : null}
                <PersonLink
                  email={address.email}
                  linkClassName="hover:underline max-md:pointer-events-none"
                >
                  {person(address)}
                </PersonLink>
              </Fragment>
            ))}
            {date ? (
              <span className="text-muted-foreground"> · {date}</span>
            ) : null}
          </span>
        </p>
        {message.to.length > 0 ? (
          <p>
            <span className="text-muted-foreground">
              {translate("crm.mail_reader.to")}{" "}
            </span>
            {people(message.to)}
          </p>
        ) : null}
        {message.cc.length > 0 ? (
          <p>
            <span className="text-muted-foreground">
              {translate("crm.mail_reader.cc")}{" "}
            </span>
            {people(message.cc)}
          </p>
        ) : null}
        <div className="flex items-center gap-1">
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
        </div>
      </header>

      {files.length > 0 ? (
        <ul
          aria-label={translate("crm.mail_reader.attachments")}
          className="flex flex-wrap gap-2 text-[13px]"
        >
          {files.map((file) => (
            <li key={file.blobId} className="max-w-full min-w-0">
              <a
                href={blobPath(accountId, file.blobId, file.name)}
                download={file.name}
                title={file.name}
                aria-label={translate("crm.mail_reader.download_named", {
                  name: file.name,
                })}
                className="inline-flex max-w-full min-h-11 items-center gap-2 rounded-xl border border-border/60 bg-sub/60 px-3 outline-none transition-colors duration-[var(--dur-fast)] hover:bg-brand-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:min-h-8"
              >
                <ActionGlyph action="download" className="size-4 shrink-0" />
                <span className="min-w-0 truncate">{file.name}</span>
                <span className="shrink-0 text-muted-foreground">
                  {size(file.size)}
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}

      {message.remoteImages > 0 && !message.imagesShown ? (
        <p
          className="flex items-center gap-1 text-sm text-muted-foreground"
          role="status"
        >
          {translate("crm.mail_reader.images_blocked", {
            smart_count: message.remoteImages,
          })}
          <IconAction
            action="showImages"
            label={translate("crm.mail_reader.show_images")}
            onClick={() => setShowImages(true)}
          />
        </p>
      ) : null}

      <ReaderCards accountId={accountId} messageId={messageId} />

      <iframe
        title={translate("crm.mail_reader.frame_title")}
        sandbox={FRAME_SANDBOX}
        referrerPolicy="no-referrer"
        src={`/api/mail/accounts/${encodeURIComponent(accountId)}/messages/${encodeURIComponent(messageId)}/render?images=${showImages}`}
        className="h-[60vh] w-full rounded-xl border-0"
      />
    </article>
  );
};
