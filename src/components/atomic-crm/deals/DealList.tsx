import {
  ListBase,
  useGetIdentity,
  useListContext,
  useTranslate,
} from "ra-core";
import { ListErrorState } from "../misc/ErrorState";
import { matchPath, useLocation } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { ExportButton } from "@/components/admin/export-button";

import { DataImportButton } from "../dataImport/DataImportButton";
import { DealArchivedList } from "./DealArchivedList";
import { DealCreate } from "./DealCreate";
import { DealEdit } from "./DealEdit";
import { DealEmpty } from "./DealEmpty";
import { DealListContent } from "./DealListContent";
import { DealListFilter } from "./DealListFilter";
import { DealShow } from "./DealShow";
import { DEAL_COLUMN_PAGE_SIZE } from "./useDealColumns";

// The board's own query feeds the count, the empty check and the company chips;
// each column loads its cards page by page (see useDealColumns).
const PER_PAGE = DEAL_COLUMN_PAGE_SIZE;

const DealList = () => {
  const { identity } = useGetIdentity();
  if (!identity) return null;

  return (
    <ListBase
      perPage={PER_PAGE}
      filter={{ "archived_at@is": null }}
      sort={{ field: "index", order: "DESC" }}
    >
      <DealLayout />
    </ListBase>
  );
};

// Placeholder shown while the board loads: a title bar and four column tiles.
const DealBoardSkeleton = () => (
  <div
    data-slot="deal-board-skeleton"
    aria-hidden="true"
    className="flex w-full flex-col gap-4"
  >
    <Skeleton className="h-8 w-40" />
    <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,10.5rem),1fr))]">
      {[0, 1, 2, 3].map((n) => (
        <div
          key={n}
          className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-3 shadow-xs"
        >
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ))}
    </div>
  </div>
);

const DealLayout = () => {
  const translate = useTranslate();
  const location = useLocation();
  const matchCreate = matchPath("/deals/create", location.pathname);
  const matchShow = matchPath("/deals/:id/show", location.pathname);
  const matchEdit = matchPath("/deals/:id", location.pathname);

  const { data, isPending, error, filterValues, total } = useListContext();
  const hasFilters = filterValues && Object.keys(filterValues).length > 0;

  if (isPending) return <DealBoardSkeleton />;
  if (error) return <ListErrorState />;
  if (!data?.length && !hasFilters)
    return (
      <DealEmpty>
        <DealShow open={!!matchShow} id={matchShow?.params.id} />
        <DealArchivedList />
      </DealEmpty>
    );

  return (
    <section className="flex w-full flex-col gap-4 pb-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[28px] leading-9 font-semibold tracking-tight">
          {translate("crm.deals.title")}
          <span className="sr-only">, </span>
          <span className="ml-3 inline-flex rounded-full bg-brand-soft px-2.5 align-middle text-sm font-medium text-brand-strong tabular-nums">
            {total}
          </span>
        </h1>
        <div className="flex items-center gap-2 max-md:[&_button]:h-[44px]">
          <DataImportButton resource="deals" />
          <ExportButton />
        </div>
      </div>
      <DealListFilter />
      <p role="status" className="sr-only">
        {translate("crm.deals.results", { smart_count: total ?? 0 })}
      </p>
      {data?.length ? (
        <DealListContent />
      ) : (
        <p className="py-8 text-center text-[13px] text-muted-foreground">
          {translate("crm.deals.empty_filtered")}
        </p>
      )}
      <DealArchivedList />
      <DealCreate open={!!matchCreate} />
      <DealEdit open={!!matchEdit && !matchCreate} id={matchEdit?.params.id} />
      <DealShow open={!!matchShow} id={matchShow?.params.id} />
    </section>
  );
};

export default DealList;
