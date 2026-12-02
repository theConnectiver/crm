import { useGetList, useTranslate, type Identifier } from "ra-core";
import { Search } from "lucide-react";
import { useId, useState } from "react";

import { OwnershipLine } from "../ownership/OwnershipFilters";
import type { MailApi } from "../mail/mailbox-switch/mailApi";
import type { Contact, Ownership } from "../types";
import { Avatar } from "./Avatar";
import { ContactCard } from "./ContactCard";
import { fullName } from "./contactName";
import { SendersList } from "./SendersList";
import { useUnknownSenders } from "./useUnknownSenders";

type ContactRecord = Contact & Ownership;

const PAGE_SIZE = 50;

const tabClass =
  "min-h-11 px-3 -mb-px border-b-2 border-transparent text-sm font-medium text-muted-foreground aria-selected:border-foreground aria-selected:text-foreground aria-selected:font-semibold outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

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

  return (
    <div className="flex flex-col md:flex-row min-h-96 border-t">
      <div className="max-md:w-full w-80 shrink-0 border-b md:border-b-0 md:border-r flex flex-col">
        {available && (
          <div
            role="tablist"
            aria-label={translate("crm.contacts_module.views")}
            className="flex flex-wrap gap-1 px-2 border-b"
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
            <div className="p-3 border-b flex flex-col gap-1">
              <label htmlFor={searchId} className="text-sm font-medium">
                {translate("crm.contacts_module.search")}
              </label>
              <div className="flex items-center gap-2 px-3 rounded-md border border-input text-muted-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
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
                    ? translate("crm.contacts_module.no_result")
                    : translate("crm.contacts_module.count", {
                        smart_count: contacts.length,
                      })}
              </p>
            </div>
            <ul
              aria-label={translate("crm.contacts_module.list")}
              className="overflow-y-auto"
            >
              {contacts.map((contact) => (
                <li key={contact.id} className="border-b">
                  <button
                    type="button"
                    onClick={() => setSelected(contact.id)}
                    aria-current={contact.id === selected ? "true" : undefined}
                    className="relative flex w-full items-center gap-3 text-left px-4 py-2 min-h-11 hover:bg-muted/50 aria-[current=true]:bg-muted aria-[current=true]:[&_.name]:font-semibold outline-none before:absolute before:inset-y-0 before:left-0 before:w-1 focus-visible:before:bg-foreground focus-visible:[&_.name]:underline"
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
                      />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="grow min-w-0 p-6 max-md:p-4">
        {selected == null ? (
          <p className="p-10 text-center text-[13px] text-muted-foreground">
            {translate("crm.contacts_module.pick")}
          </p>
        ) : (
          <ContactCard key={selected} id={selected} />
        )}
      </div>
    </div>
  );
};
