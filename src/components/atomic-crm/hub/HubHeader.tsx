import { useState } from "react";
import { RecordRepresentation, useRecordContext, useTranslate } from "ra-core";
import { useNavigate, useSearchParams } from "react-router";

import { useIsMobile } from "@/hooks/use-mobile";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { CALENDAR_PATH } from "../calendar/views/route";
import { ContactMergeDialog } from "../contacts/ContactMergeButton";
import { toTelHref } from "../contacts/ContactPersonalInfo";
import { Avatar } from "../contacts/Avatar";
import { useExportVCard } from "../contacts/useExportVCard";
import { MobileCompanyLink } from "../contacts/MobileCompanyLink";
import {
  ActionGlyph,
  IconAction,
  IconActionLink,
  IconMenuTrigger,
} from "../misc/IconAction";
import { MAIL_MODULE_PATH } from "../mail/route";
import type { Contact } from "../types";
import { hubBackTarget } from "./hubKeys";
import { HUB_PRESENCE } from "./hubSlots";

const MENU_ITEM =
  "cursor-pointer h-12 md:h-8 px-4 md:px-2 text-base md:text-sm gap-2";

/**
 * The header of the hub: back (keeps `?from=`), the 40 px avatar, name and
 * company, then one icon per action and an overflow with the rarer ones. On a
 * phone the icons sit on a second line so every target keeps 44 px.
 */
export const HubHeader = ({
  onNote,
  onTask,
  onEdit,
  onDelete,
}: {
  onNote: () => void;
  onTask: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [mergeOpen, setMergeOpen] = useState(false);
  const exportVCard = useExportVCard();
  const isMobile = useIsMobile();
  const Presence = HUB_PRESENCE;
  if (!record) return null;

  const phone = record.phone_jsonb?.find((entry) => entry.number)?.number;
  const hasCompany = record.company_id != null;

  const actions = (
    <>
      <IconActionLink
        action="compose"
        variant="default"
        label={translate("crm.hub.actions.write")}
        to={`${MAIL_MODULE_PATH}?compose=new`}
      />
      <IconActionLink
        action="newEvent"
        label={translate("crm.hub.actions.plan")}
        to={CALENDAR_PATH}
      />
      <IconAction
        action="newTask"
        label={translate("crm.hub.actions.task")}
        onClick={onTask}
      />
      <IconAction
        action="addNote"
        label={translate("crm.hub.actions.note")}
        onClick={onNote}
      />
      {phone ? (
        <IconActionLink
          action="call"
          label={translate("crm.hub.actions.call")}
          href={toTelHref(phone)}
        />
      ) : (
        <IconAction
          action="call"
          label={translate("crm.hub.actions.call")}
          disabled
        />
      )}
      <DropdownMenu>
        <IconMenuTrigger
          action="more"
          label={translate("crm.hub.actions.more")}
        />
        <DropdownMenuContent align="end">
          <DropdownMenuItem className={MENU_ITEM} onClick={onEdit}>
            <ActionGlyph action="edit" className="size-4" />
            {translate("crm.hub.actions.edit")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className={MENU_ITEM}
            onClick={() => setMergeOpen(true)}
          >
            <ActionGlyph action="merge" className="size-4" />
            {translate("crm.hub.actions.merge")}
          </DropdownMenuItem>
          <DropdownMenuItem className={MENU_ITEM} onClick={exportVCard}>
            <ActionGlyph action="exportVCard" className="size-4" />
            {translate("crm.hub.actions.export_vcard")}
          </DropdownMenuItem>
          <DropdownMenuItem className={MENU_ITEM} onClick={onDelete}>
            <ActionGlyph action="trash" className="size-4" />
            {translate("crm.hub.actions.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );

  return (
    <header
      data-slot="hub-header"
      className="mb-4 rounded-2xl border border-border/60 bg-background px-4 shadow-xs max-md:mb-0 max-md:px-2"
    >
      <div className="flex h-16 items-center gap-3">
        <IconAction
          action="back"
          className="max-md:-ml-3"
          label={translate("ra.action.back")}
          onClick={() => navigate(hubBackTarget(params.get("from")))}
        />
        <Avatar />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl leading-7 font-semibold tracking-tight">
            <RecordRepresentation />
          </h1>
          {record.title || hasCompany ? (
            <div className="flex min-w-0 flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
              {record.title ? (
                <span className="truncate">
                  {hasCompany
                    ? translate("resources.contacts.position_at", {
                        title: record.title,
                      })
                    : record.title}
                </span>
              ) : null}
              {hasCompany ? (
                <MobileCompanyLink companyId={record.company_id!} />
              ) : null}
            </div>
          ) : null}
          <Presence />
        </div>
        {isMobile ? null : (
          <div className="flex items-center gap-1">{actions}</div>
        )}
      </div>
      {isMobile ? (
        <div className="flex h-11 items-center justify-between border-t border-border/60">
          {actions}
        </div>
      ) : null}
      <ContactMergeDialog
        open={mergeOpen}
        onClose={() => setMergeOpen(false)}
      />
    </header>
  );
};
