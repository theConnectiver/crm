import { useGetList, useTranslate } from "ra-core";
import { matchPath, useLocation, Link } from "react-router";
import type { ReactNode } from "react";
import { CreateButton } from "@/components/admin/create-button";
import { CircleDollarSign } from "lucide-react";

import { EmptyState } from "../misc/EmptyState";
import { LoadingState } from "../misc/LoadingState";

// Height reserved while the contact check runs: the icon, a title, a sentence and a button.
const EMPTY_LOADING_HEIGHT = 240;

import type { Contact } from "../types";
import { DealCreate } from "./DealCreate";

export const DealEmpty = ({ children }: { children?: ReactNode }) => {
  const translate = useTranslate();
  const location = useLocation();
  const matchCreate = matchPath("/deals/create", location.pathname);

  // get Contact data
  const { data: contacts, isPending: contactsLoading } = useGetList<Contact>(
    "contacts",
    {
      pagination: { page: 1, perPage: 1 },
    },
  );

  if (contactsLoading) return <LoadingState height={EMPTY_LOADING_HEIGHT} />;

  const hasContacts = !!contacts && contacts.length > 0;
  return (
    <>
      <EmptyState
        icon={CircleDollarSign}
        title={translate("resources.deals.empty.title")}
        headingLevel={1}
        hint={
          hasContacts
            ? translate("resources.deals.empty.description")
            : `${translate("resources.contacts.empty.description")} ${translate("resources.deals.empty.before_create")}`
        }
        actionNode={
          hasContacts ? (
            <CreateButton label="resources.deals.action.create" />
          ) : (
            <Link to="/contacts/create" className="text-sm underline">
              {translate("resources.contacts.action.add_first")}
            </Link>
          )
        }
      />
      {hasContacts ? (
        <>
          <DealCreate open={!!matchCreate} />
          {children}
        </>
      ) : null}
    </>
  );
};
