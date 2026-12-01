import { Draggable } from "@hello-pangea/dnd";
import { useRedirect, useTranslate, RecordContextProvider } from "ra-core";
import type { KeyboardEvent } from "react";
import { ReferenceField } from "@/components/admin/reference-field";
import { cn } from "@/lib/utils";

import type { Deal, DealStage } from "../types";
import { formatDealAmount, formatDealCategories } from "./dealUtils";
import { useDealCategories, useDealMoney } from "./useDealPipeline";

export const DealCard = ({
  deal,
  index,
  stages,
  onMove,
}: {
  deal: Deal;
  index: number;
  stages: DealStage[];
  onMove: (deal: Deal, stage: string) => void;
}) => {
  if (!deal) return null;

  return (
    <Draggable draggableId={String(deal.id)} index={index}>
      {(provided, snapshot) => (
        <DealCardContent
          provided={provided}
          snapshot={snapshot}
          deal={deal}
          stages={stages}
          onMove={onMove}
        />
      )}
    </Draggable>
  );
};

/**
 * One deal as a row of the board: name, company, amount and categories. No
 * frame of its own (one surface); only the row being dragged is lifted.
 */
export const DealCardContent = ({
  provided,
  snapshot,
  deal,
  stages,
  onMove,
}: {
  provided?: any;
  snapshot?: any;
  deal: Deal;
  stages?: DealStage[];
  onMove?: (deal: Deal, stage: string) => void;
}) => {
  const translate = useTranslate();
  const categories = useDealCategories();
  const { currency, locale } = useDealMoney();
  const redirect = useRedirect();
  const open = () => {
    redirect(`/deals/${deal.id}/show`, undefined, undefined, undefined, {
      _scrollToTop: false,
    });
  };
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    provided?.dragHandleProps?.onKeyDown?.(event);
    if (event.key === "Enter" && !event.defaultPrevented) open();
  };

  return (
    <div
      {...provided?.draggableProps}
      {...provided?.dragHandleProps}
      ref={provided?.innerRef}
      onClick={open}
      onKeyDown={handleKeyDown}
      className={cn(
        "flex min-h-[44px] cursor-pointer flex-col justify-center gap-0.5 border-b border-border px-1 py-2 outline-0 focus-visible:outline-2 focus-visible:outline-ring",
        snapshot?.isDragging && "bg-background shadow-md",
      )}
    >
      <RecordContextProvider value={deal}>
        <span className="truncate text-sm font-medium">{deal.name}</span>
        <span className="truncate text-xs text-muted-foreground">
          <ReferenceField
            source="company_id"
            reference="companies"
            link={false}
          />
        </span>
        <span className="truncate text-xs text-muted-foreground tabular-nums">
          {formatDealAmount(deal.amount, currency, locale)}
          {deal.categories?.length
            ? ` · ${formatDealCategories(categories, deal.categories)}`
            : ""}
        </span>
      </RecordContextProvider>
      {stages && onMove ? (
        // Phone: the stage select moves the deal; the drag stays for desktop.
        <select
          value={deal.stage}
          aria-label={translate("crm.deals.move_to", { name: deal.name })}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => onMove(deal, event.target.value)}
          className="mt-1 h-[44px] w-full rounded-md border border-input bg-transparent px-2 text-sm outline-0 focus-visible:outline-2 focus-visible:outline-ring md:hidden"
        >
          {stages.some((stage) => stage.value === deal.stage) ? null : (
            <option value={deal.stage}>{deal.stage}</option>
          )}
          {stages.map((stage) => (
            <option key={stage.value} value={stage.value}>
              {stage.label}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
};
