import { useTranslate } from "ra-core";

import { IconActionLink } from "../../misc/IconAction";
import { useDealStages } from "../../deals/useDealPipeline";
import type { CardProps, OtherItem } from "../timeline/timelineApi";
import { formatClock } from "../timeline/timelineFormat";
import { RecordCard } from "./RecordCard";
import { asId, asText } from "./recordFields";

/**
 * A deal of the contact as a card: « Affaire passée à l'étape « <étape> » » for a stage
 * change (« Affaire créée en <étape> » for the creation), the deal name under
 * it, one icon that opens the deal. Only the deal items of the timeline reach it.
 */
export const DealStageCard = ({ item }: CardProps) =>
  item.kind === "deal" ? <DealStageCardView item={item} /> : null;

const DealStageCardView = ({ item }: { item: OtherItem }) => {
  const translate = useTranslate();
  const { stages } = useDealStages();
  const toStage = asText(item.toStage) ?? "";
  const stage = stages.find((s) => s.value === toStage)?.label ?? toStage;
  const name = asText(item.name) ?? "";
  const dealId = asId(item.dealId);
  const text =
    item.change === "created"
      ? translate("crm.hub.cards.deal_created", { stage })
      : translate("crm.hub.cards.deal_stage", { stage });
  return (
    <RecordCard label={translate("crm.hub.cards.deal_label", { text, name })}>
      <div className="min-w-0 flex-1 py-2.5 md:py-1.5">
        <div className="break-words font-medium">{text}</div>
        <div className="flex items-center gap-2 text-muted-foreground">
          <span className="min-w-0 truncate">{name}</span>
          <time
            dateTime={new Date(item.ts).toISOString()}
            className="shrink-0 text-xs"
          >
            {formatClock(item.ts)}
          </time>
        </div>
      </div>
      {dealId ? (
        <IconActionLink
          action="open"
          label={translate("crm.hub.cards.deal_open")}
          to={`/deals/${dealId}/show`}
        />
      ) : null}
    </RecordCard>
  );
};
