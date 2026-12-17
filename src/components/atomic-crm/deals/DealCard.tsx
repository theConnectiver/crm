import { Draggable } from "@hello-pangea/dnd";
import {
  useGetManyAggregate,
  useRedirect,
  useTranslate,
  RecordContextProvider,
  type Identifier,
} from "ra-core";
import { useState, type KeyboardEvent } from "react";
import { ReferenceField } from "@/components/admin/reference-field";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

import { EditSheet } from "../misc/EditSheet";
import { IconAction, IconSelect } from "../misc/IconAction";
import { ownerDisplayName } from "../ownership/ownerDisplayName";
import { useOwnerName } from "../ownership/useOwnerName";
import type { Contact, Deal, DealStage } from "../types";
import { DealInputs } from "./DealInputs";
import {
  formatDealAmount,
  formatDealCategories,
  formatISODateString,
  isPastISODate,
  toISODateOnly,
} from "./dealUtils";
import { useDealCategories, useDealMoney } from "./useDealPipeline";
import { useDealMailDrop } from "./useMailDeal";

// A card shows at most this many contact chips, then one "+N" chip.
const MAX_CONTACT_CHIPS = 2;

const chipClass =
  "inline-flex max-w-full min-w-0 items-center rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground";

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

// A closing date stored as a full date-time is saved back as its plain day.
const keepClosingDay = (data: Deal): Deal => ({
  ...data,
  expected_closing_date:
    toISODateOnly(data.expected_closing_date) ?? data.expected_closing_date,
});

const DealCardEditAction = ({ deal }: { deal: Deal }) => {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);

  return (
    <>
      <IconAction
        action="edit"
        label={translate("crm.edit_sheet.edit_deal", { name: deal.name })}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
      />
      {open ? (
        <EditSheet
          resource="deals"
          id={deal.id}
          open={open}
          onOpenChange={setOpen}
          redirect={false}
          mutationMode="pessimistic"
          transform={keepClosingDay}
          title={translate("crm.edit_sheet.deal_title")}
        >
          <DealInputs />
        </EditSheet>
      ) : null}
    </>
  );
};

/**
 * One deal as a row of the board: name, company, amount and categories, then
 * the owner avatar, the closing date and the contact chips. The card is the one raised
 * surface of the board (the column behind it is bare); the card being dragged is lifted.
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
  // Board cards (they carry the stage list) accept a dropped mail; the archived list does not.
  const mailDrop = useDealMailDrop(deal.id, Boolean(stages && onMove));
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
      {...mailDrop}
      ref={provided?.innerRef}
      onClick={open}
      onKeyDown={handleKeyDown}
      className={cn(
        "flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-border/60 bg-card px-3 py-2.5 shadow-xs outline-0 transition-[background-color,box-shadow] hover:bg-accent hover:shadow-sm focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none",
        snapshot?.isDragging && "shadow-md",
        "data-[mail-over]:bg-accent",
      )}
    >
      <RecordContextProvider value={deal}>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm font-medium tracking-tight break-words">
            {deal.name}
          </span>
          <span className="text-xs text-muted-foreground break-words">
            <ReferenceField
              source="company_id"
              reference="companies"
              link={false}
            />
          </span>
          <span className="text-xs text-muted-foreground tabular-nums break-words">
            <span className="font-semibold text-foreground">
              {formatDealAmount(deal.amount, currency, locale)}
            </span>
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
      <div className="flex shrink-0 items-center gap-1">
        <DealCardEditAction deal={deal} />
        {stages && onMove ? (
          // Phone: the one stage-menu icon of the card (registry action "move",
          // 44 px, tooltip on long press) opens the native picker and moves the
          // deal; the drag stays for desktop. One small control per row.
          <div className="md:hidden">
            <IconSelect
              action="move"
              label={translate("crm.deals.move_to", { name: deal.name })}
              value={deal.stage}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => onMove(deal, event.target.value)}
            >
              {stages.some((stage) => stage.value === deal.stage) ? null : (
                <option value={deal.stage}>{deal.stage}</option>
              )}
              {stages.map((stage) => (
                <option key={stage.value} value={stage.value}>
                  {stage.label}
                </option>
              ))}
            </IconSelect>
          </div>
        ) : null}
      </div>
    </div>
  );
};
