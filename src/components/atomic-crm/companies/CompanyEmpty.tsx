import { Building2 } from "lucide-react";
import { useTranslate } from "ra-core";

import { CreateButton } from "@/components/admin/create-button";
import { DataImportButton } from "../dataImport/DataImportButton";

/** An empty account: one invitation, then the two ways to add a company. */
export const CompanyEmpty = () => {
  const translate = useTranslate();
  return (
    <div
      data-slot="empty-state"
      className="mx-auto flex max-w-md flex-col items-center gap-5 rounded-2xl border border-border/60 bg-card px-6 py-14 text-center shadow-xs"
    >
      <span
        data-slot="empty-icon"
        className="flex size-12 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong"
      >
        <Building2 aria-hidden="true" className="size-6" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-lg font-semibold tracking-tight">
          {translate("resources.companies.empty.title", {
            _: "No companies found",
          })}
        </h1>
        <p className="text-sm text-muted-foreground text-pretty">
          {translate("resources.companies.empty.description", {
            _: "It seems your company list is empty.",
          })}
        </p>
      </div>
      <div className="flex gap-2">
        <CreateButton label="resources.companies.action.create" />
        <DataImportButton resource="companies" />
      </div>
    </div>
  );
};
