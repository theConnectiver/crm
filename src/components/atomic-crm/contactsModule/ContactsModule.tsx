import { useGetList, useTranslate, type Identifier } from "ra-core";
import { Search, UserRound, UserSearch } from "lucide-react";
import { useId, useState } from "react";

import { ContactCreateSheet } from "../contacts/ContactCreateSheet";

import { OwnershipLine } from "../ownership/OwnershipFilters";
import type { MailApi } from "../mail/mailbox-switch/mailApi";
import type { Contact, Ownership } from "../types";
import { EmptyState } from "../misc/EmptyState";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar } from "./Avatar";
import { ContactCard } from "./ContactCard";
import { fullName } from "./contactName";
import { SendersList } from "./SendersList";
import { useUnknownSenders } from "./useUnknownSenders";

type ContactRecord = Contact & Ownership;

const PAGE_SIZE = 50;

const tabClass =
  "min-h-11 px-3 -mb-px border-b-2 border-transparent text-sm font-medium text-muted-foreground aria-selected:border-brand aria-selected:text-brand-strong aria-selected:font-semibold outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

/**
 * Contacts module (address book): list, search and card of the shared address
 * book, on one surface with rules between the panes. It reads and writes
 * through the same `contacts` resource as the CRM contact screens, so both
 * always show the same card. Names, e-mails and phones are saved to Stalwart
 * first (C3); owner and organization stay in the CRM. "Senders without a card"
 * lists who wrote to the Inbox and is not in the book yet; it is not drawn when
 * the mailbox cannot be read.
 */
export const ContactsModule = ({ mailApi }: { mailApi?: MailApi }) => {
  const translate = useTranslate();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Identifier | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [view, setView] = useState<"contacts" | "senders">("contacts");
  const searchId = useId();
  const q = search.trim();
  const { data: contacts = [], isPending } = useGetList<ContactRecord>(
    "contacts",
    {
      pagination: { page: 1, perPage: PAGE_SIZE },
      sort: { field: "last_name", order: "ASC" },
      filter: q ? { q } : {},
    },
  );
  const { available, senders } = useUnknownSenders(mailApi);
  const showSenders = available && view === "senders";
  const listEmpty = showSenders
    ? senders.length === 0
    : !isPending && contacts.length === 0;
  // The "pick a contact" pane only helps when there is something to pick: it is
  // hidden on a phone until a card is open, and everywhere when the list is empty.
  const paneClass =
    selected != null ? "" : listEmpty ? "hidden" : "max-md:hidden";

  return (
    <div className="flex flex-col md:flex-row min-h-96 overflow-hidden rounded-2xl border border-border/60 bg-card shadow-xs">
      <div
        className={`max-md:w-full shrink-0 border-b border-border/60 md:border-b-0 flex flex-col ${selected == null && listEmpty ? "md:w-full" : "w-80 md:border-r"}`}
      >
        {available && (
          <div
            role="tablist"
            aria-label={translate("crm.contacts_module.views")}
            className="flex flex-wrap gap-1 px-3 border-b border-border/60"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === "contacts"}
              onClick={() => setView("contacts")}
              className={tabClass}
            >
              {translate("crm.contacts_module.tab_contacts")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "senders"}
              onClick={() => setView("senders")}
              className={tabClass}
            >
              {translate("crm.contacts_module.tab_senders")}{" "}
              <span className="text-xs text-muted-foreground">
                {senders.length}
              </span>
            </button>
          </div>
        )}
        {showSenders ? (
          <SendersList senders={senders} />
        ) : (
          <>
            <div className="p-3 border-b border-border/60 flex flex-col gap-1.5">
              <label htmlFor={searchId} className="text-sm font-medium">
                {translate("crm.contacts_module.search")}
              </label>
              <div className="flex items-center gap-2 px-3 rounded-[10px] border border-input bg-background text-muted-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
                <Search className="size-4 shrink-0" aria-hidden="true" />
                <input
                  id={searchId}
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={translate("crm.contacts_module.search_hint")}
                  className="w-full min-h-11 bg-transparent text-sm text-foreground outline-none"
                />
              </div>
              <p
                role="status"
                aria-live="polite"
                className="text-xs text-muted-foreground"
              >
                {isPending
                  ? ""
                  : contacts.length === 0
                    ? ""
                    : translate("crm.contacts_module.count", {
                        smart_count: contacts.length,
                      })}
              </p>
            </div>
            <ul
              aria-label={translate("crm.contacts_module.list")}
              className="overflow-y-auto"
            >
              {isPending &&
                Array.from({ length: 6 }, (_, i) => (
                  <li
                    key={i}
                    aria-hidden="true"
                    className="flex items-center gap-3 px-4 py-2.5"
                  >
                    <Skeleton className="size-8 rounded-full" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-24" />
                    </div>
                  </li>
                ))}
              {!isPending && contacts.length === 0 && (
                <li role="status">
                  <EmptyState
                    icon={UserSearch}
                    title={translate("crm.contacts_module.no_result")}
                    action={{
                      action: "newContact",
                      label: translate("resources.contacts.action.new"),
                      onClick: () => setCreateOpen(true),
                    }}
                  />
                </li>
              )}
              {contacts.map((contact) => (
                <li
                  key={contact.id}
                  className="border-b border-border/40 last:border-b-0"
                >
                  <button
                    type="button"
                    onClick={() => setSelected(contact.id)}
                    aria-current={contact.id === selected ? "true" : undefined}
                    className="relative flex items-center gap-3 text-left px-4 py-2 min-h-14 transition-colors hover:bg-brand-soft/60 aria-[current=true]:bg-brand-soft aria-[current=true]:[&_.name]:font-semibold aria-[current=true]:[&_[data-slot=avatar]]:bg-card aria-[current=true]:[&_[data-slot=avatar]]:ring-1 aria-[current=true]:[&_[data-slot=avatar]]:ring-brand outline-none max-md:mx-2 max-md:w-[calc(100%-1rem)] max-md:rounded-xl md:w-full before:absolute before:inset-y-0 before:left-0 before:w-1 max-md:before:hidden aria-[current=true]:before:bg-brand focus-visible:before:bg-brand focus-visible:[&_.name]:underline max-md:focus-visible:outline-2 max-md:focus-visible:-outline-offset-2 max-md:focus-visible:outline-ring"
                  >
                    <Avatar name={fullName(contact)} />
                    <span className="min-w-0 flex-1">
                      <span className="name block text-sm font-medium max-[399px]:line-clamp-2 min-[400px]:truncate">
                        {fullName(contact)}
                      </span>
                      <OwnershipLine
                        ownerEmail={contact.owner_email}
                        organizationName={contact.organization_name}
                        isDraft={contact.is_draft === 1}
                        className="truncate text-sm text-muted-foreground"
                      />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div
        className={`grow min-w-0 bg-background/40 p-6 max-md:p-4 ${paneClass}`}
      >
        {selected == null ? (
          <EmptyState
            icon={UserRound}
            title={translate("crm.contacts_module.pick")}
          />
        ) : (
          <ContactCard key={selected} id={selected} />
        )}
      </div>
      {createOpen && (
        <ContactCreateSheet open={createOpen} onOpenChange={setCreateOpen} />
      )}
    </div>
  );
};
