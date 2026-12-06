import {
  useGetIdentity,
  useGetRecordRepresentation,
  useRecordContext,
  useTranslate,
} from "ra-core";
import { useState, type DragEvent } from "react";

import {
  useMailAccounts,
  ownAccountId,
} from "../../mail/mailbox-switch/useMailAccounts";
import type { Contact } from "../../types";
import { TimelineWithNotes } from "../interimSlots";
import { HubComposer } from "./HubComposer";

const hasFiles = (event: DragEvent) =>
  [...event.dataTransfer.types].includes("Files");

/** The caller's own mailbox: the account the composer saves drafts in. */
const useOwnAccountId = (): string | null => {
  const { accounts } = useMailAccounts();
  const { data: identity, isPending } = useGetIdentity();
  return isPending ? null : ownAccountId(accounts, identity?.id);
};

/**
 * The thread slot of the hub: the timeline (which draws the messages just
 * sent as pending bubbles) and the composer docked under it. A file dragged over the thread
 * shows a dashed overlay "Déposer pour joindre" and drops into the composer.
 */
export const HubThreadSlot = () => {
  const record = useRecordContext<Contact>();
  const getName = useGetRecordRepresentation("contacts");
  const translate = useTranslate();
  const accountId = useOwnAccountId();
  const [over, setOver] = useState(false);
  const [dropped, setDropped] = useState<File[]>([]);
  if (!record) return null;
  const contactId = Number(record.id);
  return (
    <div
      className="flex min-w-0 flex-col"
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setOver(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(false);
        setDropped([...event.dataTransfer.files]);
      }}
    >
      <div className="relative min-w-0 flex-1">
        <TimelineWithNotes />
        {over && (
          <div
            data-testid="hub-drop-overlay"
            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center border-2 border-dashed border-primary bg-background/80 text-sm font-medium"
          >
            {translate("crm.hub.composer.drop")}
          </div>
        )}
      </div>
      {accountId && (
        <HubComposer
          accountId={accountId}
          contactId={contactId}
          contactName={String(getName(record))}
          dropped={dropped}
          onDroppedHandled={() => setDropped([])}
        />
      )}
    </div>
  );
};
