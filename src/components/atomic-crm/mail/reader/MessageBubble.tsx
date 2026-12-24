import { useQuery } from "@tanstack/react-query";
import { useLocaleState, useTranslate } from "ra-core";
import { useState } from "react";
import { InitialsAvatar } from "../../contacts/InitialsAvatar";
import { ActionGlyph, IconAction } from "../../misc/IconAction";
import { BubbleBody } from "./BubbleBody";
import { SenderActions } from "./SenderActions";
import { ReaderCards } from "./cards/ReaderCards";
import { blobPath, type ConversationItem, type ReaderApi } from "./readerApi";

const label = ({ name, email }: { name: string | null; email: string }) =>
  name || email;

/**
 * One message as a chat bubble: received on the left (neutral, with avatar and
 * name), sent from one of our identities on the right (accent colour). A
 * collapsed bubble shows the preview as a button; the open one shows the body,
 * the attachments, the blocked-images notice and the cards. The per-message
 * actions sit in a toolbar revealed on hover and on keyboard focus (always on
 * a phone).
 */
export const MessageBubble = ({
  accountId,
  item,
  open,
  onToggle,
  dealShortcut,
  api,
}: {
  accountId: string;
  item: ConversationItem;
  open: boolean;
  onToggle: () => void;
  dealShortcut: boolean;
  api: ReaderApi;
}) => {
  const translate = useTranslate();
  const [locale] = useLocaleState();
  const [showImages, setShowImages] = useState(false);
  const sender = item.from[0];
  const name = sender ? label(sender) : "";
  const time = item.receivedAt
    ? new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(
        new Date(item.receivedAt),
      )
    : null;
  const content = useQuery({
    queryKey: ["mail", accountId, "content", item.id, showImages],
    queryFn: () => api.getContent(accountId, item.id, { showImages }),
    enabled: open,
    gcTime: showImages ? 0 : undefined,
    placeholderData: (previous) => previous,
  });
  const message = content.data;
  const files = message?.attachments.filter((a) => !a.inline) ?? [];

  return (
    <li
      className={`group flex gap-2 ${item.own ? "flex-row-reverse" : ""}`}
      data-side={item.own ? "right" : "left"}
    >
      {item.own ? null : <InitialsAvatar name={name} />}
      <article
        aria-label={name}
        // An iframe has no width of its own: an open mail takes all it may.
        className={`flex ${open ? "w-full " : ""}min-w-0 max-w-[min(44rem,88%)] flex-col gap-2 rounded-2xl px-3 py-2 text-sm max-md:max-w-[92%] ${
          item.own
            ? "rounded-br-sm bg-brand text-brand-foreground"
            : "rounded-bl-sm bg-sub"
        }`}
      >
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className={`flex min-h-11 w-full items-center gap-2 rounded-md text-left outline-none focus-visible:underline focus-visible:outline-2 focus-visible:-outline-offset-2 md:min-h-6 ${
            item.own
              ? "focus-visible:outline-brand-foreground"
              : "focus-visible:outline-ring"
          }`}
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{name}</span>
            <span className={open ? "sr-only" : "block truncate text-xs"}>
              {item.preview}
            </span>
          </span>
          {time ? <time className="shrink-0 text-xs">{time}</time> : null}
        </button>
        {open ? (
          <>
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
                      className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-border/60 bg-card px-3 text-card-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring md:min-h-8"
                    >
                      <ActionGlyph
                        action="download"
                        className="size-4 shrink-0"
                      />
                      <span className="min-w-0 truncate">{file.name}</span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
            {message && message.remoteImages > 0 && !message.imagesShown ? (
              <p className="flex items-center gap-1 text-xs" role="status">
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
            <ReaderCards accountId={accountId} messageId={item.id} api={api} />
            {message ? (
              <BubbleBody
                accountId={accountId}
                messageId={item.id}
                showImages={showImages}
                document={message.document}
                own={item.own}
              />
            ) : null}
            <div
              role="toolbar"
              aria-label={translate("crm.mail_reader.message_actions")}
              className="flex items-center gap-1 rounded-lg bg-card text-card-foreground md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:focus-within:opacity-100"
            >
              <SenderActions
                accountId={accountId}
                messageId={item.id}
                sender={sender}
                api={api}
                dealShortcut={dealShortcut}
              />
            </div>
          </>
        ) : null}
      </article>
    </li>
  );
};
