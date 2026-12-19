import { ListErrorState } from "../misc/ErrorState";
import { Link } from "react-router";
import {
  type Identifier,
  useCreatePath,
  useListContext,
  useLocaleState,
  useTranslate,
} from "ra-core";

import { cn } from "@/lib/utils";
import { formatLocalizedDate } from "../misc/RelativeDate";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Company, Ownership } from "../types";
import { CompanyAvatar } from "./CompanyAvatar";
import { getTranslatedCompanySizeLabel } from "./getTranslatedCompanySizeLabel";
import { useSectorLabel } from "./useSectorLabel";
import { sizes } from "./sizes";
import { ActionGlyph, IconAction } from "../misc/IconAction";
import { ColumnResizeHandle } from "../misc/ColumnResizeHandle";
import { useColumnWidths } from "../misc/useColumnWidths";

const WIDTHS_STORE_KEY = "crm.companies.table.widths";

type Resizer = ReturnType<typeof useColumnWidths>;

/** Resize handle of one header, `relative` parent required. */
const Handle = ({
  field,
  label,
  resizer,
}: {
  field: string;
  label: string;
  resizer: Resizer;
}) => {
  const [widths, setWidth, resetWidth] = resizer;
  return (
    <ColumnResizeHandle
      label={label}
      width={widths[field]}
      onResize={(width) => setWidth(field, width)}
      onAuto={() => resetWidth(field)}
    />
  );
};

// Columns appear by the width of the table itself (container queries), not of
// the window: the filter column and the side navigation take a variable share
// of the page, and the table must never be wider than its box. Below the
// sector column, the name line carries the sector and the owner.
const col = {
  counts: "hidden @lg:table-cell",
  sector: "hidden @2xl:table-cell max-w-56 break-words",
  created: "hidden @2xl:table-cell whitespace-nowrap",
  size: "hidden @3xl:table-cell whitespace-nowrap",
  owner: "hidden @4xl:table-cell max-w-56 break-words",
};

// "4 déc." on the compact row: no year, no weekday.
const formatShortDate = (date: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(
    new Date(date),
  );

const SortHeader = ({
  field,
  label,
  className,
  resizer,
}: {
  field: string;
  label: string;
  className?: string;
  resizer?: Resizer;
}) => {
  const { sort, setSort } = useListContext();
  const translate = useTranslate();
  const active = sort?.field === field;
  const next = active && sort?.order === "ASC" ? "DESC" : "ASC";
  return (
    <th
      scope="col"
      aria-sort={
        active ? (sort?.order === "ASC" ? "ascending" : "descending") : "none"
      }
      style={
        resizer?.[0][field]
          ? { width: resizer[0][field], minWidth: resizer[0][field] }
          : undefined
      }
      className={cn(
        "relative h-11 px-3 text-left text-xs font-medium md:h-10",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => setSort({ field, order: next })}
        aria-label={translate("crm.companies.sort_by", {
          field: label,
          _: label,
        })}
        className="inline-flex h-11 min-w-11 items-center gap-1 text-muted-foreground md:h-10 outline-0 focus-visible:outline-2 focus-visible:outline-ring"
      >
        {label}
        {active &&
          (sort?.order === "ASC" ? (
            <ActionGlyph
              action="moveUp"
              className="size-3"
              aria-hidden="true"
            />
          ) : (
            <ActionGlyph
              action="moveDown"
              className="size-3"
              aria-hidden="true"
            />
          ))}
      </button>
      {resizer ? (
        <Handle field={field} label={label} resizer={resizer} />
      ) : null}
    </th>
  );
};

type CompanyTableProps = {
  /** True while the deletion of this company can still be undone. */
  isHidden: (id: Identifier) => boolean;
  onDelete: (company: Company) => void;
};

export const CompanyTable = ({ isHidden, onDelete }: CompanyTableProps) => {
  const { data, error, isPending } = useListContext<Company & Ownership>();
  const resizer = useColumnWidths(WIDTHS_STORE_KEY);
  const translate = useTranslate();
  const createPath = useCreatePath();
  const [locale = "fr"] = useLocaleState();
  const { companySectors } = useConfigurationContext();
  const labelOf = useSectorLabel();
  if (isPending) return null;
  if (error) return <ListErrorState />;

  const rows = data.filter((company) => !isHidden(company.id));
  const sectorLabel = (value?: string) =>
    (() => {
      const sector = companySectors.find((s) => s.value === value);
      return sector ? labelOf(sector) : undefined;
    })();
  const sizeLabel = (id?: number) => {
    const size = sizes.find((s) => s.id === id);
    return size ? getTranslatedCompanySizeLabel(size, translate) : undefined;
  };
  // A masked owner (id set, e-mail hidden) is not an unassigned company.
  const ownerLabel = (company: Company & Ownership) =>
    company.owner_email ??
    (company.owner_id != null
      ? translate("crm.ownership.owner_hidden")
      : undefined);
  const head = (key: string) => translate(`crm.companies.columns.${key}`);

  return (
    <div className="@container min-w-0">
      <table className="w-full border-collapse text-sm">
        <thead className="border-b border-border/60 bg-muted/40">
          <tr>
            <SortHeader field="name" label={head("name")} />
            <th
              scope="col"
              style={
                resizer[0].sector
                  ? { width: resizer[0].sector, minWidth: resizer[0].sector }
                  : undefined
              }
              className={cn(
                col.sector,
                "relative h-10 px-3 text-left text-xs font-medium text-muted-foreground",
              )}
            >
              {head("sector")}
              <Handle field="sector" label={head("sector")} resizer={resizer} />
            </th>
            <th
              scope="col"
              style={
                resizer[0].size
                  ? { width: resizer[0].size, minWidth: resizer[0].size }
                  : undefined
              }
              className={cn(
                col.size,
                "relative h-10 px-3 text-left text-xs font-medium text-muted-foreground",
              )}
            >
              {head("size")}
              <Handle field="size" label={head("size")} resizer={resizer} />
            </th>
            <th
              scope="col"
              style={
                resizer[0].owner
                  ? { width: resizer[0].owner, minWidth: resizer[0].owner }
                  : undefined
              }
              className={cn(
                col.owner,
                "relative h-10 px-3 text-left text-xs font-medium text-muted-foreground",
              )}
            >
              {head("owner")}
              <Handle field="owner" label={head("owner")} resizer={resizer} />
            </th>
            <SortHeader
              field="nb_contacts"
              label={head("contacts")}
              className={cn(col.counts, "text-right")}
              resizer={resizer}
            />
            <th
              scope="col"
              style={
                resizer[0].deals
                  ? { width: resizer[0].deals, minWidth: resizer[0].deals }
                  : undefined
              }
              className={cn(
                col.counts,
                "relative h-10 px-3 text-right text-xs font-medium text-muted-foreground",
              )}
            >
              {head("deals")}
              <Handle field="deals" label={head("deals")} resizer={resizer} />
            </th>
            <SortHeader
              field="created_at"
              label={head("created_at")}
              className={col.created}
              resizer={resizer}
            />
            <th scope="col" className="w-11 p-0">
              <span className="sr-only">{head("actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((company) => (
            <tr
              key={company.id}
              className="border-b border-border/60 transition-colors last:border-b-0 hover:bg-muted/50"
            >
              <td className="w-full max-w-0 px-3 py-2.5">
                <Link
                  to={createPath({
                    resource: "companies",
                    id: company.id,
                    type: "show",
                  })}
                  className="flex min-h-11 items-center gap-3 no-underline"
                >
                  <CompanyAvatar record={company} />
                  <span className="min-w-0">
                    <span className="block break-words font-medium leading-tight">
                      {company.name}
                    </span>
                    <span className="block break-words text-xs text-muted-foreground @2xl:hidden">
                      {[
                        sectorLabel(company.sector),
                        ownerLabel(company) &&
                          `${head("owner")} : ${ownerLabel(company)}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    <span className="block break-words text-xs text-muted-foreground @lg:hidden">
                      {[
                        translate("crm.companies.contacts_count", {
                          smart_count: company.nb_contacts ?? 0,
                        }),
                        translate("crm.companies.deals_count", {
                          smart_count: company.nb_deals ?? 0,
                        }),
                        company.created_at
                          ? formatShortDate(company.created_at, locale)
                          : undefined,
                      ]
                        .filter((part) => part !== undefined)
                        .join(" · ")}
                    </span>
                  </span>
                </Link>
              </td>
              <td className={cn(col.sector, "px-3")}>
                {sectorLabel(company.sector) ? (
                  <span className="inline-flex max-w-full items-center rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-medium text-brand-strong">
                    {sectorLabel(company.sector)}
                  </span>
                ) : null}
              </td>
              <td className={cn(col.size, "px-3 text-muted-foreground")}>
                {sizeLabel(company.size)}
              </td>
              <td className={cn(col.owner, "px-3 text-muted-foreground")}>
                {ownerLabel(company)}
              </td>
              <td className={cn(col.counts, "px-3 text-right tabular-nums")}>
                {company.nb_contacts ?? 0}
              </td>
              <td className={cn(col.counts, "px-3 text-right tabular-nums")}>
                {company.nb_deals ?? 0}
              </td>
              <td className={cn(col.created, "px-3 text-muted-foreground")}>
                {company.created_at
                  ? formatLocalizedDate(company.created_at, locale)
                  : ""}
              </td>
              <td className="w-11 p-0 text-right">
                <IconAction
                  action="trash"
                  tone="destructive"
                  label={translate("crm.companies.delete_row", {
                    name: company.name,
                  })}
                  onClick={() => onDelete(company)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
