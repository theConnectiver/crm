import { useQuery } from "@tanstack/react-query";
import { useGetIdentity, useLocaleState, useTranslate } from "ra-core";
import { useEffect, useRef, useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  ownAccountId,
  useMailAccounts,
} from "../../mail/mailbox-switch/useMailAccounts";
import { FRAME_SANDBOX } from "../../mail/reader/MessageReader";
import { useIframeAutoHeight } from "../../mail/reader/useIframeAutoHeight";
import { blobPath, type ReaderApi } from "../../mail/reader/readerApi";
import { ActionGlyph, IconAction } from "../../misc/IconAction";
import type { CardProps, MailItem } from "./timelineApi";
import { splitQuoted } from "./splitQuoted";
import { formatClock, formatStamp } from "./timelineFormat";

/** True once the node came within 300 px of the viewport: the body loads then. */
const useSeen = () => {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const node = ref.current;
    if (seen || !node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [seen]);
  return { ref, seen };
};

/**
 * One mail as a bubble: received on the left on `--elevated`, sent on the right
 * in a brand tint, no tail, no tick. Only the mail rows of the timeline reach it.
 */
export const MailBubble = ({ item, contactName, reader }: CardProps) =>
  item.kind === "mail" ? (
    <MailBubbleView item={item} contactName={contactName} reader={reader} />
  ) : null;

const MailBubbleView = ({
  item,
  contactName,
  reader,
}: {
  item: MailItem;
  contactName: string;
  reader: ReaderApi;
}) => {
  const translate = useTranslate();
  const [locale = "fr"] = useLocaleState();
  const { data: identity } = useGetIdentity();
  const { accounts } = useMailAccounts();
  // The caller's own mailbox: the timeline never names an account.
  const accountId = ownAccountId(accounts, identity?.id);
  const { ref, seen } = useSeen();
  const [quotedOpen, setQuotedOpen] = useState(false);
  const [originalOpen, setOriginalOpen] = useState(false);
  const {
    frameRef,
    height: frameHeight,
    onLoad: onFrameLoad,
  } = useIframeAutoHeight();
  const received = item.direction === "in";

  // Same key as the mail reader: the message is fetched once for both.
  const content = useQuery({
    queryKey: ["mail", accountId, "content", item.id, false],
    queryFn: () => reader.getContent(accountId as string, item.id),
    enabled: seen && accountId !== null,
  });
  const parts = content.data ? splitQuoted(content.data.text) : null;
  const files = content.data?.attachments.filter((a) => !a.inline) ?? [];
  const label = translate(
    received ? "crm.hub.timeline.received_from" : "crm.hub.timeline.sent_to",
    { name: contactName, when: formatStamp(item.ts, new Date(), locale) },
  );

  return (
    <article
      ref={ref}
      aria-label={label}
      data-direction={item.direction}
      className={cn(
        "flex max-w-[85%] min-w-0 animate-in flex-col gap-2 rounded-2xl px-4 py-2.5 text-sm duration-200 fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none md:max-w-[min(70%,640px)]",
        received
          ? "self-start border border-elevated-border bg-elevated shadow-xs"
          : "self-end bg-brand-soft text-foreground",
        originalOpen && "w-full max-w-full md:max-w-full",
      )}
    >
      {content.isError ? (
        <p className="text-muted-foreground">
          {translate("crm.hub.timeline.body_error")}
        </p>
      ) : null}
      {content.isFetching && !content.data ? (
        <Skeleton className="h-4 w-40" />
      ) : null}
      {parts && parts.fresh !== "" ? (
        <p className="break-words whitespace-pre-wrap">{parts.fresh}</p>
      ) : null}
      {parts && quotedOpen ? (
        <p className="border-l-2 pl-2 break-words whitespace-pre-wrap text-muted-foreground">
          {parts.quoted}
        </p>
      ) : null}
      {files.length > 0 ? (
        <ul
          aria-label={translate("crm.mail_reader.attachments")}
          className="flex flex-wrap gap-2 text-[13px]"
        >
          {files.map((file) => (
            <li key={file.blobId} className="max-w-full min-w-0">
              <a
                href={blobPath(accountId as string, file.blobId, file.name)}
                download={file.name}
                title={file.name}
                aria-label={translate("crm.mail_reader.download_named", {
                  name: file.name,
                })}
                className="inline-flex max-w-full min-h-11 items-center gap-2 rounded-full bg-act px-3 outline-none hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:min-h-8"
              >
                <ActionGlyph action="download" className="size-4 shrink-0" />
                <span className="min-w-0 truncate">{file.name}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-center justify-between gap-1">
        <time
          dateTime={new Date(item.ts).toISOString()}
          className="text-xs text-muted-foreground"
        >
          {formatClock(item.ts)}
        </time>
        <div className="flex items-center">
          {parts && parts.quoted !== "" ? (
            <IconAction
              action="showQuoted"
              label={translate(
                quotedOpen
                  ? "crm.hub.timeline.hide_quoted"
                  : "crm.hub.timeline.show_quoted",
              )}
              aria-expanded={quotedOpen}
              onClick={() => setQuotedOpen((open) => !open)}
            />
          ) : null}
          {accountId ? (
            <IconAction
              action="viewOriginal"
              label={translate(
                originalOpen
                  ? "crm.hub.timeline.hide_original"
                  : "crm.hub.timeline.show_original",
              )}
              aria-expanded={originalOpen}
              onClick={() => setOriginalOpen((open) => !open)}
            />
          ) : null}
        </div>
      </div>
      {originalOpen && accountId ? (
        <iframe
          title={translate("crm.mail_reader.frame_title")}
          ref={frameRef}
          onLoad={onFrameLoad}
          style={{ height: frameHeight }}
          sandbox={FRAME_SANDBOX}
          referrerPolicy="no-referrer"
          src={`/api/mail/accounts/${encodeURIComponent(accountId)}/messages/${encodeURIComponent(item.id)}/render?images=false`}
          className="w-full rounded-md border-0 bg-white"
        />
      ) : null}
    </article>
  );
};
