import { Paperclip, Star } from "lucide-react";
import { useLocale, useTranslate } from "ra-core";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { paneControlFocus } from "../paneFocus";
import type { MailMessage } from "../mailbox-switch/mailApi";

const sender = (m: MailMessage, unknown: string): string => {
  const from = m.from[0];
  return from?.name || from?.email || unknown;
};

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** Time for today, date otherwise. Rendered as text only. */
const formatDate = (iso: string | null, locale: string): string => {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return sameDay(date, new Date())
    ? date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
};

/**
 * Messages of a folder: sender, subject, text preview and date, one row each
 * separated by a rule. The preview is plain text rendered as text; reading a
 * message in full is the reader's job. The subject button opens the message and
 * spreads over the whole row; the checkbox and the star stay above it.
 */
export const MessageList = ({
  messages,
  selected,
  onToggle,
  onToggleAll,
  onFlag,
  openId,
  onOpen,
  boxName,
}: {
  messages: MailMessage[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onToggleAll: (all: boolean) => void;
  /** Flags or unflags one message. */
  onFlag?: (id: string, flagged: boolean) => void;
  /** The message shown in the reader, marked in the list. */
  openId?: string | null;
  /** Called with the id of the message whose subject is pressed. */
  onOpen?: (id: string) => void;
  /** Name of the folder a message sits in, shown as a badge (a search crosses folders). */
  boxName?: (message: MailMessage) => string | null;
}) => {
  const translate = useTranslate();
  const locale = useLocale();
  const allSelected =
    messages.length > 0 && messages.every((m) => selected.has(m.id));
  return (
    <div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 border-b px-4 text-[13px]">
        <input
          type="checkbox"
          className="size-5 accent-primary"
          checked={allSelected}
          onChange={(event) => onToggleAll(event.target.checked)}
        />
        {translate("crm.mail.list.select_all")}
      </label>
      <ul aria-label={translate("crm.mail.list.label")}>
        {messages.map((m) => {
          const unread = m.keywords.$seen !== true;
          const flagged = m.keywords.$flagged === true;
          const subject = m.subject || translate("crm.mail.list.no_subject");
          const box = boxName?.(m) ?? null;
          return (
            <li
              key={m.id}
              className="relative flex items-start border-b px-1 hover:bg-sub data-[selected=true]:bg-sub data-[open=true]:bg-sub"
              data-selected={selected.has(m.id)}
              data-open={m.id === openId}
            >
              <label className="relative z-10 mt-1.5 flex min-h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                <input
                  type="checkbox"
                  className="size-5 accent-primary"
                  checked={selected.has(m.id)}
                  onChange={() => onToggle(m.id)}
                  aria-label={translate("crm.mail.list.select", { subject })}
                />
              </label>
              <div className="flex min-w-0 grow flex-col gap-0.5 py-2.5 pl-1 text-[13px]">
                <div className="flex items-center gap-2">
                  {unread ? (
                    <span
                      className="size-2 shrink-0 rounded-full bg-link"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span
                    title={sender(m, translate("crm.mail.list.unknown_sender"))}
                    className={`relative min-w-0 flex-1 truncate text-sm ${unread ? "font-semibold" : ""}`}
                  >
                    {sender(m, translate("crm.mail.list.unknown_sender"))}
                    {unread ? (
                      <span className="sr-only">{` (${translate("crm.mail.list.unread")})`}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatDate(m.receivedAt, locale)}
                  </span>
                </div>
                <div
                  className={`max-md:flex max-md:min-h-11 max-md:items-center ${unread ? "font-semibold" : ""}`}
                >
                  {onOpen ? (
                    <button
                      type="button"
                      data-focus-key={`message:${m.id}`}
                      aria-current={m.id === openId ? "true" : undefined}
                      onClick={() => onOpen(m.id)}
                      title={subject}
                      className="line-clamp-2 max-w-full text-left break-words outline-none max-md:min-h-11 after:absolute after:inset-0 focus-visible:underline aria-[current=true]:underline"
                    >
                      {subject}
                    </button>
                  ) : (
                    <span className="line-clamp-2 break-words" title={subject}>
                      {subject}
                    </span>
                  )}
                </div>
                <div
                  className="truncate text-muted-foreground"
                  title={m.preview}
                >
                  {m.preview}
                </div>
                {box || m.hasAttachment ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {box ? <Badge variant="outline">{box}</Badge> : null}
                    {m.hasAttachment ? (
                      <Badge variant="outline">
                        <Paperclip aria-hidden="true" />
                        <span className="sr-only">
                          {translate("crm.mail.list.attachment")}
                        </span>
                      </Badge>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {onFlag ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-pressed={flagged}
                  aria-label={translate("crm.mail.list.follow")}
                  title={translate("crm.mail.list.follow")}
                  className={`relative z-10 mt-1.5 max-md:size-11 ${paneControlFocus}`}
                  onClick={() => onFlag(m.id, !flagged)}
                >
                  <Star
                    aria-hidden="true"
                    className={flagged ? "fill-current" : ""}
                  />
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
