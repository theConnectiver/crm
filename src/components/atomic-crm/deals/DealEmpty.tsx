import { useGetList, useTranslate } from "ra-core";
import { matchPath, useLocation, Link } from "react-router";
import type { ReactNode } from "react";
import { CreateButton } from "@/components/admin/create-button";
import { Skeleton } from "@/components/ui/skeleton";
import { Handshake } from "lucide-react";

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

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-2xl border border-border/60 bg-card px-6 py-12 text-center shadow-xs">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong">
        <Handshake aria-hidden="true" className="size-6" />
      </span>
      <div className="flex flex-col gap-1 text-[13px] text-muted-foreground">
        <h1 className="text-base font-semibold text-foreground">
          {translate("resources.deals.empty.title")}
        </h1>
        {contacts && contacts.length > 0 ? (
          <p>{translate("resources.deals.empty.description")}</p>
        ) : (
          <p>
            {translate("resources.contacts.empty.description")}
            <br />
            <Link to="/contacts/create" className="underline">
              {translate("resources.contacts.action.add_first")}
            </Link>{" "}
            {translate("resources.deals.empty.before_create")}
          </p>
        )}
      </div>
      {contacts && contacts.length > 0 ? (
        <>
          <div className="flex gap-2">
            <CreateButton label="resources.deals.action.create" />
            <DataImportButton resource="deals" />
          </div>
          <DealCreate open={!!matchCreate} />
          {children}
        </>
      ) : null}
    </div>
  );
};
