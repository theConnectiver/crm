import { CreateButton } from "@/components/admin/create-button";
import { useTranslate } from "ra-core";

import { DataImportButton } from "../dataImport/DataImportButton";

export const CompanyEmpty = () => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col items-center gap-4 py-16 text-center">
      <div className="flex flex-col gap-1 text-[13px] text-muted-foreground">
        <h1 className="text-sm font-semibold text-foreground">
          {translate("resources.companies.empty.title", {
            _: "No companies found",
          })}
        </h1>
        <p>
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
