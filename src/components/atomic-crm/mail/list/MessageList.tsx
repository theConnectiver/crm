import { useLocale, useTranslate } from "ra-core";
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
 * Messages of a folder: sender, subject, text preview and date. The preview
 * is plain text rendered as text; reading a message in full is the reader's job.
 */
export const MessageList = ({
  messages,
  selected,
  onToggle,
  onToggleAll,
  openId,
  onOpen,
}: {
  messages: MailMessage[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onToggleAll: (all: boolean) => void;
  /** The message shown in the reader, marked in the list. */
  openId?: string | null;
  /** Called with the id of the message whose subject is pressed. */
  onOpen?: (id: string) => void;
}) => {
  const translate = useTranslate();
  const locale = useLocale();
  const allSelected =
    messages.length > 0 && messages.every((m) => selected.has(m.id));
  return (
    <div>
      <label className="flex items-center gap-3 px-4 py-2 text-xs text-muted-foreground border-b">
        <input
          type="checkbox"
          checked={allSelected}
          onChange={(event) => onToggleAll(event.target.checked)}
        />
        {translate("crm.mail.list.select_all")}
      </label>
      <ul aria-label={translate("crm.mail.list.label")}>
        {messages.map((m) => {
          const unread = m.keywords.$seen !== true;
          const subject = m.subject || translate("crm.mail.list.no_subject");
          return (
            <li
              key={m.id}
              className="flex items-start gap-3 px-4 py-2 border-b hover:bg-muted/50 data-[selected=true]:bg-muted data-[open=true]:bg-muted"
              data-selected={selected.has(m.id)}
              data-open={m.id === openId}
            >
              <input
                type="checkbox"
                className="mt-1"
                checked={selected.has(m.id)}
                onChange={() => onToggle(m.id)}
                aria-label={translate("crm.mail.list.select", { subject })}
              />
              <div className="min-w-0 grow">
                <div className="flex items-baseline justify-between gap-3">
                  <span
                    className={`truncate text-sm ${unread ? "font-semibold" : ""}`}
                  >
                    {sender(m, translate("crm.mail.list.unknown_sender"))}
                    {unread ? (
                      <span className="sr-only">{` (${translate("crm.mail.list.unread")})`}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {m.keywords.$flagged === true ? (
                      <span title={translate("crm.mail.list.flagged")}>
                        <span aria-hidden="true">★ </span>
                        <span className="sr-only">
                          {translate("crm.mail.list.flagged")}
                        </span>
                      </span>
                    ) : null}
                    {formatDate(m.receivedAt, locale)}
                  </span>
                </div>
                <div
                  className={`truncate text-sm ${unread ? "font-medium" : ""}`}
                >
                  {onOpen ? (
                    <button
                      type="button"
                      data-focus-key={`message:${m.id}`}
                      aria-current={m.id === openId ? "true" : undefined}
                      onClick={() => onOpen(m.id)}
                      className="max-w-full truncate text-left outline-none hover:underline aria-[current=true]:underline"
                    >
                      {subject}
                    </button>
                  ) : (
                    subject
                  )}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {m.preview}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
