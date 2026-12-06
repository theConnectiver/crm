import { Draggable } from "@hello-pangea/dnd";
import { ChevronsUpDown } from "lucide-react";
import {
  useGetManyAggregate,
  useRedirect,
  useTranslate,
  RecordContextProvider,
  type Identifier,
} from "ra-core";
import type { KeyboardEvent } from "react";
import { ReferenceField } from "@/components/admin/reference-field";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

import { ownerDisplayName } from "../ownership/ownerDisplayName";
import { useOwnerName } from "../ownership/useOwnerName";
import type { Contact, Deal, DealStage } from "../types";
import {
  formatDealAmount,
  formatDealCategories,
  formatISODateString,
  isPastISODate,
} from "./dealUtils";
import { useDealCategories, useDealMoney } from "./useDealPipeline";

// A card shows at most this many contact chips, then one "+N" chip.
const MAX_CONTACT_CHIPS = 2;

const chipClass =
  "inline-flex max-w-full min-w-0 items-center rounded-full bg-background px-2 py-0.5 text-xs text-muted-foreground";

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

const initialsOf = (name: string): string =>
  name
    .split(" ")
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase();

/** The owner of the deal as a small round avatar with their initials; nothing when there is no owner. */
const OwnerAvatar = ({ ownerId }: { ownerId?: Identifier | null }) => {
  const email = useOwnerName(ownerId);
  if (!email || email === "??") return null;
  const name = ownerDisplayName({ email });
  return (
    <Avatar size="sm" role="img" aria-label={name} title={name}>
      <AvatarFallback>{initialsOf(name)}</AvatarFallback>
    </Avatar>
  );
};

/** The expected closing date, in the red of errors once the day is over. */
const ClosingDate = ({ value }: { value?: string | null }) => {
  const translate = useTranslate();
  const { locale } = useDealMoney();
  if (!value) return null;
  const label = formatISODateString(value, locale);
  if (!label) return null;
  const isPast = isPastISODate(value);
  return (
    <>
      <span
        className={cn(
          "text-xs tabular-nums",
          isPast ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {label}
      </span>
      {isPast ? (
        <span className="sr-only">, {translate("crm.common.past")}</span>
      ) : null}
    </>
  );
};

/** The contacts of the deal as pills (display only): two names, then "+N". */
const ContactChips = ({ ids }: { ids: Identifier[] }) => {
  const { data } = useGetManyAggregate<Contact>("contacts_summary", { ids });
  const names = (data ?? [])
    .filter(Boolean)
    .map((contact) =>
      `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim(),
    )
    .filter((name) => name.length > 0);
  if (names.length === 0) return null;
  const shown = names.slice(0, MAX_CONTACT_CHIPS);
  const hidden = names.slice(MAX_CONTACT_CHIPS);
  return (
    <>
      {shown.map((name, index) => (
        <span key={`${index}-${name}`} className={chipClass}>
          <span className="truncate">{name}</span>
        </span>
      ))}
      {hidden.length > 0 ? (
        <span className={chipClass} title={hidden.join(", ")}>
          +{hidden.length}
        </span>
      ) : null}
    </>
  );
};

/**
 * One deal as a row of the board: name, company, amount and categories, then
 * the owner avatar, the closing date and the contact chips. No frame of its
 * own (one surface); only the row being dragged is lifted.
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
        "flex min-h-[44px] cursor-pointer items-center gap-2 border-b border-border px-1 py-2 outline-0 focus-visible:outline-2 focus-visible:outline-ring",
        snapshot?.isDragging && "bg-background shadow-md",
      )}
    >
      <RecordContextProvider value={deal}>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm font-medium break-words">{deal.name}</span>
          <span className="text-xs text-muted-foreground break-words">
            <ReferenceField
              source="company_id"
              reference="companies"
              link={false}
            />
          </span>
          <span className="text-xs text-muted-foreground tabular-nums break-words">
            {formatDealAmount(deal.amount, currency, locale)}
            {deal.categories?.length
              ? ` · ${formatDealCategories(categories, deal.categories)}`
              : ""}
          </span>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 empty:hidden">
            <OwnerAvatar ownerId={deal.owner_id} />
            <ClosingDate value={deal.expected_closing_date} />
            {deal.contact_ids?.length ? (
              <ContactChips ids={deal.contact_ids} />
            ) : null}
          </div>
        </div>
      </RecordContextProvider>
      {stages && onMove ? (
        // Phone: a 44 px button with the stage select laid over it moves the
        // deal (the native picker opens); the drag stays for desktop. One small
        // control per row instead of a wide select, so the board stays short.
        <div className="relative size-[44px] shrink-0 rounded-md text-muted-foreground focus-within:outline-2 focus-within:outline-ring md:hidden">
          <ChevronsUpDown
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2"
          />
          <select
            value={deal.stage}
            aria-label={translate("crm.deals.move_to", { name: deal.name })}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => onMove(deal, event.target.value)}
            className="absolute inset-0 size-full appearance-none rounded-md opacity-0 outline-0"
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
        </div>
      ) : null}
    </div>
  );
};
