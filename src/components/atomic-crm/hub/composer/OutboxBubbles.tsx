import { useTranslate } from "ra-core";
import { ActionGlyph, IconAction } from "../../misc/IconAction";
import { paneControlFocus } from "../../mail/paneFocus";
import { useHubSend, useOutbox, type OutboxItem } from "./useHubSend";
import type { HubSendApi } from "./hubSendApi";

const STATUS_ICON = {
  sending: "sending",
  sent: "confirm",
  failed: "loadError",
} as const;

/**
 * The messages just sent from the composer, as bubbles: the text, the subject,
 * the files, and one status icon (sending, sent, failed). A failed bubble
 * carries one retry icon; the retry reuses the idempotency key. Drawn at the
 * end of the timeline, oldest first; an item whose mail is already in the
 * timeline (`sentEmailIds` holds its `emailId`) is hidden.
 */
export const OutboxBubbles = ({
  contactId,
  api,
  sentEmailIds,
}: {
  contactId: number | string;
  api?: HubSendApi;
  sentEmailIds?: ReadonlySet<string>;
}) => {
  const translate = useTranslate();
  const all = useOutbox(contactId);
  const { retry } = useHubSend(contactId, api);
  const items = all.filter(
    (item) => !(item.emailId && sentEmailIds?.has(item.emailId)),
  );
  if (items.length === 0) return null;
  return (
    <ul
      aria-label={translate("crm.hub.composer.outbox")}
      className="flex flex-col gap-2"
    >
      {items.map((item) => (
        <Bubble key={item.key} item={item} onRetry={() => retry(item)} />
      ))}
    </ul>
  );
};

const Bubble = ({
  item,
  onRetry,
}: {
  item: OutboxItem;
  onRetry: () => void;
}) => {
  const translate = useTranslate();
  const status = translate(`crm.hub.composer.${item.status}`);
  return (
    <li
      data-status={item.status}
      className="ml-auto flex max-w-[85%] min-w-0 flex-col gap-1 rounded-2xl rounded-br-sm bg-muted px-3 py-2 text-sm"
    >
      <span className="text-xs font-medium text-muted-foreground">
        {item.subject || translate("crm.hub.composer.no_subject")}
      </span>
      <p className="break-words whitespace-pre-wrap">{item.text}</p>
      {item.attachments.length > 0 && (
        <p className="text-xs break-all text-muted-foreground">
          {item.attachments.map((a) => a.name).join(", ")}
        </p>
      )}
      <span
        role="status"
        className="flex items-center justify-end gap-1 text-xs text-muted-foreground"
      >
        <ActionGlyph
          action={STATUS_ICON[item.status]}
          className={
            item.status === "failed" ? "size-4 text-destructive" : "size-4"
          }
        />
        {status}
        {item.status === "failed" && (
          <IconAction
            action="retry"
            label={translate("crm.hub.composer.retry")}
            className={paneControlFocus}
            onClick={onRetry}
          />
        )}
      </span>
    </li>
  );
};
