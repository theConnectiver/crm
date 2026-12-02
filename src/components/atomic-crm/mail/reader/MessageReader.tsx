import { useQuery } from "@tanstack/react-query";
import { useLocaleState, useTranslate } from "ra-core";
import { Paperclip } from "lucide-react";
import { useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AddSenderToContacts } from "./AddSenderToContacts";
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
 */
export const MessageReader = ({
  accountId,
  messageId,
  api = defaultApi,
}: {
  accountId: string;
  messageId: string;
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
    return <p aria-busy="true">{translate("crm.mail_reader.loading")}</p>;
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
      className="flex flex-col gap-3"
    >
      <header className="flex flex-col gap-1 text-sm">
        <h2 className="text-[22px] leading-tight font-semibold">
          {message.subject || translate("crm.mail_reader.no_subject")}
        </h2>
        <p>
          <span className="text-muted-foreground">
            {translate("crm.mail_reader.from")}{" "}
          </span>
          {people(message.from)}
          {date ? (
            <span className="text-muted-foreground"> · {date}</span>
          ) : null}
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
      </header>

      {message.remoteImages > 0 && !message.imagesShown ? (
        <p className="text-sm text-muted-foreground" role="status">
          {translate("crm.mail_reader.images_blocked", {
            smart_count: message.remoteImages,
          })}{" "}
          <button
            type="button"
            className="underline outline-none focus-visible:no-underline focus-visible:bg-sub"
            onClick={() => setShowImages(true)}
          >
            {translate("crm.mail_reader.show_images")}
          </button>
        </p>
      ) : null}

      <iframe
        title={translate("crm.mail_reader.frame_title")}
        sandbox={FRAME_SANDBOX}
        referrerPolicy="no-referrer"
        src={`/api/mail/accounts/${encodeURIComponent(accountId)}/messages/${encodeURIComponent(messageId)}/render?images=${showImages}`}
        className="h-[60vh] w-full border-0"
      />

      {files.length > 0 ? (
        <section
          aria-labelledby={`attachments-${message.id}`}
          className="flex flex-col gap-2 border-t pt-3 text-sm"
        >
          <h3 id={`attachments-${message.id}`} className="font-semibold">
            {translate("crm.mail_reader.attachments")}
          </h3>
          <ul className="flex flex-col gap-1.5">
            {files.map((file) => (
              <li key={file.blobId} className="flex items-center gap-2">
                <Paperclip aria-hidden className="size-4 shrink-0" />
                <span className="min-w-0 truncate" title={file.name}>
                  {file.name}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {size(file.size)}
                </span>
                <a
                  href={blobPath(accountId, file.blobId, file.name)}
                  download={file.name}
                  aria-label={translate("crm.mail_reader.download_named", {
                    name: file.name,
                  })}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    "ml-auto shrink-0",
                  )}
                >
                  {translate("crm.mail_reader.download")}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {sender ? <AddSenderToContacts sender={sender} /> : null}
    </article>
  );
};
