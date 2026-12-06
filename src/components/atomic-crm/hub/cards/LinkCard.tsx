import { useTranslate } from "ra-core";

import { IconActionLink } from "../../misc/IconAction";
import { MAIL_MODULE_PATH } from "../../mail/route";
import type { CardProps, OtherItem } from "../timeline/timelineApi";
import { formatClock } from "../timeline/timelineFormat";
import { RecordCard } from "./RecordCard";
import { asText } from "./recordFields";

const LINK_TEXT = {
  task: "crm.hub.cards.link_task",
  note: "crm.hub.cards.link_note",
  deal: "crm.hub.cards.link_deal",
  contact: "crm.hub.cards.link_contact",
} as const;

type LinkType = keyof typeof LINK_TEXT;

const isLinkType = (value: unknown): value is LinkType =>
  typeof value === "string" && Object.keys(LINK_TEXT).includes(value);

/**
 * A record made from a mail (task, note, deal) or a contact added from one, as
 * a card with one icon that opens the mail. The server returns a link only to
 * the user who made it, so the card, and the mail it opens, are the viewer's
 * own. Only the link items of the timeline reach it.
 */
export const LinkCard = ({ item }: CardProps) =>
  item.kind === "link" ? <LinkCardView item={item} /> : null;

const LinkCardView = ({ item }: { item: OtherItem }) => {
  const translate = useTranslate();
  const type = item.entityType;
  const messageId = asText(item.messageId);
  if (!isLinkType(type)) return null;
  const text = translate(LINK_TEXT[type]);
  return (
    <RecordCard label={text}>
      <div className="min-w-0 flex-1 py-2.5 md:py-1.5">
        <div className="break-words font-medium">{text}</div>
        <time
          dateTime={new Date(item.ts).toISOString()}
          className="text-xs text-muted-foreground"
        >
          {formatClock(item.ts)}
        </time>
      </div>
      {messageId ? (
        <IconActionLink
          action="open"
          label={translate("crm.hub.cards.link_open")}
          to={`${MAIL_MODULE_PATH}?message=${encodeURIComponent(messageId)}`}
        />
      ) : null}
    </RecordCard>
  );
};
