import { File } from "lucide-react";
import { Checkbox } from "../Checkbox";
import { MAIL_ROW_HEIGHT } from "./rowMetrics";
import { useLocale, useTranslate } from "ra-core";
import { Badge } from "@/components/ui/badge";
import { InitialsAvatar as Avatar } from "../../contacts/InitialsAvatar";
import { IconAction } from "../../misc/IconAction";
import { PersonLink } from "../../misc/PersonLink";
import { writeMailDrag } from "../dragPayload";
import { paneControlFocus } from "../paneFocus";
import type { MailMessage } from "../mailbox-switch/mailApi";

const sender = (m: MailMessage, unknown: string): string => {
  const from = m.from[0];
  return from?.name || from?.email || unknown;
};

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/**
 * Time for today, day and month for the rest of this year, with the year only
 * for an earlier year. Rendered as text only.
 */
const formatDate = (iso: string | null, locale: string, now: Date): string => {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (sameDay(date, now))
    return date.toLocaleTimeString(locale, {
      hour: "2-digit",
      minute: "2-digit",
    });
  return date.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
};

/**
 * Messages of a folder: avatar, sender, subject, text preview and date, one row
 * each separated by a rule. The preview is plain text rendered as text; reading
 * a message in full is the reader's job. The subject button opens the message
 * and spreads over the whole row; the check box and the star stay above it.
 *
 * Wide screens: the check box sits over the avatar and replaces it while the
 * row is hovered or holds focus, and on every row once a message is selected.
 * Below 768 px the check box is always shown, next to the avatar. The check
 * box label is a 44 px square at every width.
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
  accountId,
  accountOf,
  onRowAction,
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
  /** The mail account: when given, a row can be dragged (agenda, deals) with this account in the payload. */
  accountId?: string;
  /** The account of a row, for a list that mixes accounts (the unified inbox). Wins over `accountId`. */
  accountOf?: (id: string) => string;
  /** Hover actions of a row: archive, delete, read or unread. Hidden on a phone, where the selection bar acts. */
  onRowAction?: (
    id: string,
    action: "archive" | "trash" | "markRead" | "markUnread",
  ) => void;
}) => {
  const translate = useTranslate();
  const locale = useLocale();
  const now = new Date();
  const selecting = selected.size > 0;
  const allSelected =
    messages.length > 0 && messages.every((m) => selected.has(m.id));
  return (
    <div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 border-b border-border/60 px-4 text-[13px] text-muted-foreground">
        <Checkbox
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
          const from = m.from[0];
          const senderName = sender(
            m,
            translate("crm.mail.list.unknown_sender"),
          );
          return (
            <li
              key={m.id}
              className="group/row relative flex items-start border-b border-border/60 px-1 transition-colors duration-[var(--dur-fast)] before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-brand before:opacity-0 hover:bg-sub/70 data-[open=true]:bg-brand-soft/60 data-[open=true]:before:opacity-100 data-[selected=true]:bg-brand-soft/60"
              style={{ minHeight: MAIL_ROW_HEIGHT }}
              data-selected={selected.has(m.id)}
              data-open={m.id === openId}
              data-selecting={selecting}
              draggable={accountOf || accountId ? true : undefined}
              onDragStart={
                accountOf || accountId
                  ? (event) => {
                      // A row of the selection drags the whole selection.
                      const group =
                        selected.has(m.id) && selected.size > 1
                          ? messages.filter((x) => selected.has(x.id))
                          : [m];
                      writeMailDrag(event.dataTransfer, {
                        v: 1,
                        accountId: accountOf?.(m.id) ?? accountId!,
                        messages: group.map((x) => ({
                          id: x.id,
                          threadId: x.threadId,
                          subject: x.subject,
                        })),
                      });
                    }
                  : undefined
              }
            >
              <div className="pointer-events-none relative z-10 mt-1.5 flex shrink-0 items-start md:grid md:size-11 md:place-items-center">
                <label className="pointer-events-auto flex min-h-11 w-11 cursor-pointer items-center justify-center rounded-md has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-[-2px] has-[input:focus-visible]:outline-ring md:col-start-1 md:row-start-1 md:opacity-0 md:group-hover/row:opacity-100 md:group-focus-within/row:opacity-100 md:group-data-[selecting=true]/row:opacity-100">
                  <Checkbox
                    checked={selected.has(m.id)}
                    onChange={() => onToggle(m.id)}
                    aria-label={translate("crm.mail.list.select", { subject })}
                  />
                </label>
                <span className="flex min-h-11 items-center md:col-start-1 md:row-start-1 md:group-hover/row:opacity-0 md:group-focus-within/row:opacity-0 md:group-data-[selecting=true]/row:opacity-0">
                  <span className="max-md:hidden">
                    <Avatar name={from?.name || from?.email || ""} />
                  </span>
                  <PersonLink
                    email={from?.email}
                    label={translate("crm.hub.open_person", {
                      name: senderName,
                    })}
                    className="flex min-h-11 min-w-11 items-center justify-center md:hidden"
                    linkClassName="pointer-events-auto rounded-md outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  >
                    <Avatar name={from?.name || from?.email || ""} />
                  </PersonLink>
                </span>
              </div>
              <div className="flex min-w-0 grow flex-col gap-0.5 py-2.5 pl-2 text-[13px] md:pl-1">
                <div className="flex items-center gap-2">
                  {unread ? (
                    <span
                      className="size-2 shrink-0 rounded-full bg-brand"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span
                    title={senderName}
                    className={`relative min-w-0 flex-1 truncate text-sm ${unread ? "font-semibold" : "font-medium"}`}
                  >
                    <PersonLink
                      email={from?.email}
                      linkClassName="relative z-10 outline-none hover:underline focus-visible:underline max-md:pointer-events-none"
                    >
                      {senderName}
                    </PersonLink>
                    {unread ? (
                      <span className="sr-only">{` (${translate("crm.mail.list.unread")})`}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatDate(m.receivedAt, locale, now)}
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
                      className="line-clamp-2 max-w-full text-left break-words outline-none max-md:min-h-11 after:absolute after:inset-0 focus-visible:underline"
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
                  className="truncate text-[13px] text-muted-foreground"
                  title={m.preview}
                >
                  {m.preview}
                </div>
                {box || m.hasAttachment ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {box ? <Badge variant="secondary">{box}</Badge> : null}
                    {m.hasAttachment ? (
                      <Badge variant="secondary">
                        <File aria-hidden="true" />
                        <span className="sr-only">
                          {translate("crm.mail.list.attachment")}
                        </span>
                      </Badge>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {onRowAction ? (
                <div className="relative z-10 mt-1.5 flex opacity-0 transition-opacity duration-[var(--dur-fast)] group-focus-within/row:opacity-100 group-hover/row:opacity-100 max-md:hidden">
                  <IconAction
                    action="archive"
                    label={translate("crm.mail.panes.row_archive")}
                    className={paneControlFocus}
                    onClick={() => onRowAction(m.id, "archive")}
                  />
                  <IconAction
                    action={unread ? "markRead" : "markUnread"}
                    label={translate(
                      unread
                        ? "crm.mail.panes.row_read"
                        : "crm.mail.panes.row_unread",
                    )}
                    className={paneControlFocus}
                    onClick={() =>
                      onRowAction(m.id, unread ? "markRead" : "markUnread")
                    }
                  />
                  <IconAction
                    action="trash"
                    label={translate("crm.mail.panes.row_trash")}
                    className={paneControlFocus}
                    onClick={() => onRowAction(m.id, "trash")}
                  />
                </div>
              ) : null}
              {onFlag ? (
                <IconAction
                  action="flag"
                  size="icon"
                  filled={flagged}
                  aria-pressed={flagged}
                  label={translate("crm.mail.list.follow")}
                  className={`relative z-10 mt-1.5 ${paneControlFocus}`}
                  onClick={() => onFlag(m.id, !flagged)}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
