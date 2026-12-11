import {
  ListBase,
  type Identifier,
  useDelete,
  useGetIdentity,
  useListContext,
  useTranslate,
} from "ra-core";
import { SearchX } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "../misc/EmptyState";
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
import { CompanyShow } from "./CompanyShow";
import { PreviewProvider } from "../split/PreviewContext";
import { PreviewPane } from "../split/PreviewPane";
import { ResizableSplit } from "../split/ResizableSplit";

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

  if (isPending) return <CompanyListSkeleton />;
  if (error) return <ListErrorState />;
  if (!data?.length && !hasFilters) return <CompanyEmpty />;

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
      <PreviewProvider>
        {({ enabled, id, select }) => {
          const body = (
            <div className="flex flex-col gap-4 md:flex-row md:items-start">
              <CompanyListFilter />
              <div className="min-w-0 flex-1 overflow-clip rounded-2xl border border-border/60 bg-card shadow-xs">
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
          );
          return enabled ? (
            <ResizableSplit
              storageKey="cosmo.split.companies"
              list={body}
              detail={
                id ? (
                  <PreviewPane
                    openTo={`/companies/${id}/show`}
                    onClose={() => select(null)}
                  >
                    <CompanyShow key={id} id={id} embedded />
                  </PreviewPane>
                ) : null
              }
            />
          ) : (
            body
          );
        }}
      </PreviewProvider>
    </section>
  );
};

const CompanyListSkeleton = () => (
  <section
    className="flex flex-col gap-5 pb-2"
    aria-busy="true"
    data-slot="company-list-skeleton"
  >
    <Skeleton className="h-9 w-48" />
    <div className="overflow-hidden rounded-2xl border border-border/60 bg-card shadow-xs">
      {Array.from({ length: 6 }, (_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 border-b border-border/60 px-4 py-3 last:border-b-0"
        >
          <Skeleton className="size-10 rounded-xl" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
        </div>
      ))}
    </div>
  </section>
);
