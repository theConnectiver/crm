import { Draggable } from "@hello-pangea/dnd";
import { useRedirect, RecordContextProvider } from "ra-core";
import type { KeyboardEvent } from "react";
import { ReferenceField } from "@/components/admin/reference-field";
import { cn } from "@/lib/utils";

import type { Deal } from "../types";
import { formatDealAmount, formatDealCategories } from "./dealUtils";
import { useDealCategories, useDealMoney } from "./useDealPipeline";

export const DealCard = ({ deal, index }: { deal: Deal; index: number }) => {
  if (!deal) return null;

  return (
    <Draggable draggableId={String(deal.id)} index={index}>
      {(provided, snapshot) => (
        <DealCardContent provided={provided} snapshot={snapshot} deal={deal} />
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
}: {
  provided?: any;
  snapshot?: any;
  deal: Deal;
}) => {
  const categories = useDealCategories();
  const { currency, locale } = useDealMoney();
  const redirect = useRedirect();
  const open = () => {
    redirect(`/deals/${deal.id}/show`, undefined, undefined, undefined, {
      _scrollToTop: false,
    });
  };
  const handleKeyDown = (event: KeyboardEvent) => {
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
        "flex min-h-11 cursor-pointer flex-col justify-center gap-0.5 border-b border-border px-1 py-2 outline-0 focus-visible:outline-2 focus-visible:outline-ring",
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
    </div>
  );
};
