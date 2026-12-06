import {
  ListBase,
  type Identifier,
  useDelete,
  useGetIdentity,
  useListContext,
  useTranslate,
} from "ra-core";
import { ListErrorState } from "../misc/ErrorState";
import { useUndoableDelete } from "../misc/undoableDelete";
import type { Company } from "../types";
import { usePendingCompanyDeletes } from "./pendingCompanyDeletes";
import { ExportButton } from "@/components/admin/export-button";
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
    <ListBase perPage={PER_PAGE} sort={{ field: "name", order: "ASC" }}>
      <CompanyListLayout />
      <CompanyPagination />
    </ListBase>
  );
};

// The rows-per-page choice only means something once the list is longer than
// its smallest option: "200 per page" under ten rows is noise.
const ROWS_PER_PAGE_OPTIONS = [25, 50, 100, 200];

const CompanyPagination = () => {
  const { total, isPending } = useListContext();
  if (isPending || !total || total <= ROWS_PER_PAGE_OPTIONS[0]) return null;
  return <ListPagination rowsPerPageOptions={ROWS_PER_PAGE_OPTIONS} />;
};

const CompanyListLayout = () => {
  const translate = useTranslate();
  const { data, isPending, error, filterValues, total } =
    useListContext<Company>();
  const [deleteOne] = useDelete();
  const { undoableDelete, isHidden: isRowHidden } = useUndoableDelete();
  // Companies deleted from their record page are hidden here too.
  const pendingFromRecord = usePendingCompanyDeletes();
  const isHidden = (id: Identifier) =>
    isRowHidden(id) || pendingFromRecord.has(id);
  const hasFilters = filterValues && Object.keys(filterValues).length > 0;

  const onDelete = (company: Company) =>
    undoableDelete({
      id: company.id,
      message: translate("crm.companies.deleted", { name: company.name }),
      run: async () => {
        await deleteOne(
          "companies",
          { id: company.id, previousData: company },
          { returnPromise: true },
        );
      },
    });
  // The counter drops with the hidden rows, before the DELETE is sent.
  const hiddenCount = (data ?? []).filter((c) => isHidden(c.id)).length;
  const shownTotal = Math.max((total ?? 0) - hiddenCount, 0);

  if (isPending) return null;
  if (error) return <ListErrorState />;
  if (!data?.length && !hasFilters) return <CompanyEmpty />;

  return (
    <section className="flex flex-col gap-4 pb-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[22px] font-semibold">
          {translate("crm.companies.title")}
          <span className="sr-only">, </span>
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {shownTotal}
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
            <CompanyTable isHidden={isHidden} onDelete={onDelete} />
          )}
        </div>
      </div>
    </section>
  );
};
