import { useGetList, useTranslate } from "ra-core";
import { matchPath, useLocation, Link } from "react-router";
import type { ReactNode } from "react";
import { CreateButton } from "@/components/admin/create-button";
import { Skeleton } from "@/components/ui/skeleton";
import { CircleDollarSign } from "lucide-react";

import { EmptyState } from "../misc/EmptyState";

import { DataImportButton } from "../dataImport/DataImportButton";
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

  if (contactsLoading)
    return (
      <Skeleton className="mx-auto my-16 h-40 w-full max-w-sm rounded-2xl" />
    );

  const hasContacts = !!contacts && contacts.length > 0;
  return (
    <div className="mx-auto flex max-w-md flex-col items-center rounded-2xl border border-border/60 bg-card pb-8 shadow-xs">
      <EmptyState
        icon={CircleDollarSign}
        title={translate("resources.deals.empty.title")}
        headingLevel={1}
        hint={
          hasContacts
            ? translate("resources.deals.empty.description")
            : undefined
        }
      />
      {hasContacts ? (
        <>
          <div className="flex gap-2">
            <CreateButton label="resources.deals.action.create" />
            <DataImportButton resource="deals" />
          </div>
          <DealCreate open={!!matchCreate} />
          {children}
        </>
      ) : (
        <p className="px-6 text-center text-[13px] text-muted-foreground">
          {translate("resources.contacts.empty.description")}
          <br />
          <Link to="/contacts/create" className="underline">
            {translate("resources.contacts.action.add_first")}
          </Link>{" "}
          {translate("resources.deals.empty.before_create")}
        </p>
      )}
    </div>
  );
};
