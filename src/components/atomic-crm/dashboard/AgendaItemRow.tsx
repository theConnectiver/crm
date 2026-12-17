import { useEffect, useRef, useState } from "react";
import { useTranslate } from "ra-core";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ACTION_ICONS } from "../misc/actionIcons";
import {
  directionsUrl,
  firstPhone,
  resolveAddress,
  telUrl,
  type AgendaCompany,
  type AgendaContact,
  type AgendaItem,
} from "./agendaItems";

const LONG_PRESS_MS = 450;

/**
 * One line of today's agenda: time, title and the linked contact and company.
 * A menu (button for the keyboard, long press on a touch screen) offers
 * directions when an address is known and a call when a phone is known.
 */
export const AgendaItemRow = ({
  item,
  contact,
  company,
}: {
  item: AgendaItem;
  contact?: AgendaContact;
  company?: AgendaCompany;
}) => {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const longPressTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const address = resolveAddress(item, company);
  const phone = firstPhone(contact);
  const callHref = phone ? telUrl(phone) : null;
  const hasMenu = Boolean(address || callHref);

  const contactName = [contact?.first_name, contact?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();
  const subtitle = [contactName, company?.name].filter(Boolean).join(" · ");

  const timeLabel =
    item.kind === "task"
      ? translate("crm.home.agenda.task")
      : item.time == null
        ? translate("crm.home.agenda.all_day")
        : item.time;

  const clearLongPress = () => {
    if (longPressTimeout.current != null) {
      clearTimeout(longPressTimeout.current);
      longPressTimeout.current = null;
    }
  };

  useEffect(() => clearLongPress, []);

  const MoreIcon = ACTION_ICONS.more;
  const DirectionsIcon = ACTION_ICONS.directions;
  const CallIcon = ACTION_ICONS.call;

  return (
    <li
      className="flex min-h-11 items-center gap-2 rounded-xl px-3 py-2"
      onPointerDown={(event) => {
        if (event.pointerType !== "touch" || !hasMenu) return;
        clearLongPress();
        longPressTimeout.current = setTimeout(
          () => setOpen(true),
          LONG_PRESS_MS,
        );
      }}
      onPointerUp={clearLongPress}
      onPointerCancel={clearLongPress}
      onPointerLeave={clearLongPress}
      onPointerMove={clearLongPress}
      onContextMenu={(event) => {
        if (hasMenu) event.preventDefault();
      }}
    >
      <span className="shrink-0 text-sm tabular-nums">{timeLabel}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{item.title}</div>
        {subtitle ? (
          <div className="truncate text-sm text-muted-foreground">
            {subtitle}
          </div>
        ) : null}
      </div>
      {hasMenu ? (
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                className={cn(
                  buttonVariants({ variant: "ghost", size: "icon" }),
                  "size-11 shrink-0",
                )}
                aria-label={`${translate("crm.home.agenda.more")} : ${item.title}`}
              />
            }
          >
            <MoreIcon aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {address ? (
              <DropdownMenuItem
                className="min-h-11"
                render={
                  <a
                    href={directionsUrl(address)}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                <DirectionsIcon aria-hidden="true" />
                {translate("crm.home.agenda.directions")}
              </DropdownMenuItem>
            ) : null}
            {callHref ? (
              <DropdownMenuItem
                className="min-h-11"
                render={<a href={callHref} data-call={contact?.id} />}
              >
                <CallIcon aria-hidden="true" />
                {translate("crm.home.agenda.call")}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </li>
  );
};
