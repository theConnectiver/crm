import { useTranslate } from "ra-core";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";

import type { MailApi } from "../mail/mailbox-switch/mailApi";
import { SendersList } from "./SendersList";
import { useUnknownSenders } from "./useUnknownSenders";

export const SENDERS_VIEW_PARAM = "view";
export const SENDERS_VIEW_VALUE = "senders";

const tabClass =
  "inline-flex items-center min-h-11 px-3 -mb-px border-b-2 border-transparent text-sm font-medium text-muted-foreground aria-[current=page]:border-brand aria-[current=page]:text-brand-strong aria-[current=page]:font-semibold outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

/**
 * Two views of the one contact list: the contacts themselves, and the people
 * who wrote to the Inbox without a card yet (one click creates the card). The
 * view lives in the address (`?view=senders` on the contact list) so it can be linked.
 * The switch and the senders view are not drawn when the mailbox cannot be read.
 */
export const ContactsViews = ({
  mailApi,
  children,
}: {
  mailApi?: MailApi;
  children: ReactNode;
}) => {
  const translate = useTranslate();
  const [params] = useSearchParams();
  const { available, senders } = useUnknownSenders(mailApi);
  const showSenders =
    available && params.get(SENDERS_VIEW_PARAM) === SENDERS_VIEW_VALUE;
  // Same page, other view: the list's own parameters (filters, sort) stay.
  const contactsSearch = new URLSearchParams(params);
  contactsSearch.delete(SENDERS_VIEW_PARAM);
  const sendersSearch = new URLSearchParams(params);
  sendersSearch.set(SENDERS_VIEW_PARAM, SENDERS_VIEW_VALUE);

  return (
    <>
      {available && (
        <nav
          aria-label={translate("crm.contacts_module.views")}
          className="flex flex-wrap gap-1 px-6 max-md:px-4 border-b border-border/60"
        >
          <Link
            to={{ search: contactsSearch.toString() }}
            aria-current={showSenders ? undefined : "page"}
            className={tabClass}
          >
            {translate("crm.contacts_module.tab_contacts")}
          </Link>
          <Link
            to={{ search: sendersSearch.toString() }}
            aria-current={showSenders ? "page" : undefined}
            className={tabClass}
          >
            {translate("crm.contacts_module.tab_senders")}{" "}
            <span className="ml-1 text-xs text-muted-foreground">
              {senders.length}
            </span>
          </Link>
        </nav>
      )}
      {showSenders ? (
        <div className="p-6 max-md:p-4">
          <h1 className="text-[22px] font-semibold mb-4">
            {translate("crm.contacts_module.tab_senders")}
          </h1>
          <SendersList senders={senders} />
        </div>
      ) : (
        children
      )}
    </>
  );
};
