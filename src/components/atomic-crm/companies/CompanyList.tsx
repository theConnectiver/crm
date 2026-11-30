import { useGetIdentity, useListContext, useTranslate } from "ra-core";
import { ExportButton } from "@/components/admin/export-button";
import { List } from "@/components/admin/list";
import { ListPagination } from "@/components/admin/list-pagination";

import { DataImportButton } from "../dataImport/DataImportButton";
import { CompanyEmpty } from "./CompanyEmpty";
import { CompanyListFilter } from "./CompanyListFilter";
import { CompanyTable } from "./CompanyTable";

// The whole 200-row fixture fits one page; the API caps a page at 1000.
const PER_PAGE = 200;

export const CompanyList = () => {
  const { identity } = useGetIdentity();
  if (!identity) return null;
  return (
    <List
      title={false}
      perPage={PER_PAGE}
      sort={{ field: "name", order: "ASC" }}
      actions={false}
      pagination={<ListPagination rowsPerPageOptions={[25, 50, 100, 200]} />}
      className="gap-0"
    >
      <CompanyListLayout />
    </List>
  );
};

const CompanyListLayout = () => {
  const translate = useTranslate();
  const { data, isPending, filterValues, total } = useListContext();
  const hasFilters = filterValues && Object.keys(filterValues).length > 0;

  if (isPending) return null;
  if (!data?.length && !hasFilters) return <CompanyEmpty />;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[22px] font-semibold">
          {translate("crm.companies.title")}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {total}
          </span>
        </h1>
        <div className="flex items-center gap-2">
          <DataImportButton resource="companies" />
          <ExportButton />
        </div>
      </div>
      <div className="flex flex-col gap-6 md:flex-row">
        <CompanyListFilter />
        <div className="min-w-0 flex-1">
          {!data?.length ? (
            <p className="py-8 text-center text-[13px] text-muted-foreground">
              {translate("crm.companies.empty_filtered")}
            </p>
          ) : (
            <CompanyTable />
          )}
        </div>
      </div>
    </section>
  );
};
