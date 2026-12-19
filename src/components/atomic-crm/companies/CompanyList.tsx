import {
  ListBase,
  type Identifier,
  useDelete,
  useGetIdentity,
  useListContext,
  useTranslate,
} from "ra-core";
import { Building2, SearchX } from "lucide-react";
import { CreateButton } from "@/components/admin/create-button";
import { EmptyState } from "../misc/EmptyState";
import { LoadingState } from "../misc/LoadingState";
import { COMPANY_LOADING_ROWS, COMPANY_ROW_HEIGHT } from "../misc/rowHeights";
import { ListErrorState } from "../misc/ErrorState";
import { useUndoableDelete } from "../misc/undoableDelete";
import type { Company } from "../types";
import { usePendingCompanyDeletes } from "./pendingCompanyDeletes";
import { ExportButton } from "@/components/admin/export-button";
import { ListPagination } from "@/components/admin/list-pagination";

import { DataImportButton } from "../dataImport/DataImportButton";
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

  if (isPending)
    return (
      <LoadingState
        rows={COMPANY_LOADING_ROWS}
        rowHeight={COMPANY_ROW_HEIGHT}
      />
    );
  if (error) return <ListErrorState />;
  if (!data?.length && !hasFilters)
    return (
      <EmptyState
        icon={Building2}
        title={translate("resources.companies.empty.title")}
        headingLevel={1}
        hint={translate("resources.companies.empty.description")}
        actionNode={<CreateButton label="resources.companies.action.create" />}
      />
    );

  return (
    <section className="flex flex-col gap-5 pb-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-baseline gap-2 text-[28px] font-semibold leading-tight tracking-tight">
          <span>{translate("crm.companies.title")}</span>
          <span className="sr-only">, </span>
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm font-medium tabular-nums text-muted-foreground">
            {shownTotal}
          </span>
        </h1>
        <div className="flex items-center gap-2">
          <DataImportButton resource="companies" />
          <ExportButton />
        </div>
      </div>
      <div className="flex flex-col gap-4 md:flex-row md:items-start">
        <div className="md:sticky md:top-[calc(var(--top-bar-height,0px)+1rem)] md:max-h-[calc(100dvh-2rem)] md:self-start md:overflow-y-auto">
          <CompanyListFilter />
        </div>
        {/* overflow-clip keeps the rounded corners without making a scroll container, so the header can stick to the page scroll. */}
        <div className="min-w-0 flex-1 overflow-clip rounded-2xl border border-border/60 bg-card shadow-xs [&_thead]:sticky [&_thead]:top-[var(--top-bar-height,0px)] [&_thead]:z-10 [&_thead]:bg-muted">
          {!data?.length ? (
            <EmptyState
              icon={SearchX}
              title={translate("crm.companies.empty_filtered")}
            />
          ) : (
            <CompanyTable isHidden={isHidden} onDelete={onDelete} />
          )}
        </div>
      </div>
    </section>
  );
};
