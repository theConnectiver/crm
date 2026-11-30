import { ArrowDown, ArrowUp } from "lucide-react";
import { Link } from "react-router";
import {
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

// Columns hidden on a phone keep the row readable at 390 px: the name line
// carries the sector and the owner there.
const wide = "hidden md:table-cell";

const SortHeader = ({
  field,
  label,
  className,
}: {
  field: string;
  label: string;
  className?: string;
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
      className={cn("h-10 px-2 text-left text-xs font-semibold", className)}
    >
      <button
        type="button"
        onClick={() => setSort({ field, order: next })}
        aria-label={translate("crm.companies.sort_by", {
          field: label,
          _: label,
        })}
        className="inline-flex h-10 items-center gap-1 text-muted-foreground outline-0 focus-visible:outline-2 focus-visible:outline-ring"
      >
        {label}
        {active &&
          (sort?.order === "ASC" ? (
            <ArrowUp className="size-3" aria-hidden="true" />
          ) : (
            <ArrowDown className="size-3" aria-hidden="true" />
          ))}
      </button>
    </th>
  );
};

export const CompanyTable = () => {
  const { data, error, isPending } = useListContext<Company & Ownership>();
  const translate = useTranslate();
  const createPath = useCreatePath();
  const [locale = "fr"] = useLocaleState();
  const { companySectors } = useConfigurationContext();
  const labelOf = useSectorLabel();
  if (isPending || error) return null;

  const sectorLabel = (value?: string) =>
    (() => {
      const sector = companySectors.find((s) => s.value === value);
      return sector ? labelOf(sector) : undefined;
    })();
  const sizeLabel = (id?: number) => {
    const size = sizes.find((s) => s.id === id);
    return size ? getTranslatedCompanySizeLabel(size, translate) : undefined;
  };
  const head = (key: string) => translate(`crm.companies.columns.${key}`);

  return (
    <table className="w-full border-collapse text-sm">
      <thead className="border-b border-border">
        <tr>
          <SortHeader field="name" label={head("name")} />
          <th
            scope="col"
            className={cn(
              wide,
              "h-10 px-2 text-left text-xs font-semibold text-muted-foreground",
            )}
          >
            {head("sector")}
          </th>
          <th
            scope="col"
            className={cn(
              wide,
              "h-10 px-2 text-left text-xs font-semibold text-muted-foreground",
            )}
          >
            {head("size")}
          </th>
          <th
            scope="col"
            className={cn(
              wide,
              "h-10 px-2 text-left text-xs font-semibold text-muted-foreground",
            )}
          >
            {head("owner")}
          </th>
          <SortHeader
            field="nb_contacts"
            label={head("contacts")}
            className={cn(wide, "text-right")}
          />
          <th
            scope="col"
            className={cn(
              wide,
              "h-10 px-2 text-right text-xs font-semibold text-muted-foreground",
            )}
          >
            {head("deals")}
          </th>
          <SortHeader
            field="created_at"
            label={head("created_at")}
            className={wide}
          />
        </tr>
      </thead>
      <tbody>
        {data.map((company) => (
          <tr key={company.id} className="border-b border-border">
            <td className="px-2 py-2">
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
                  <span className="block truncate font-medium">
                    {company.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground md:hidden">
                    {[sectorLabel(company.sector), company.owner_email]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </Link>
            </td>
            <td className={cn(wide, "px-2 text-muted-foreground")}>
              {sectorLabel(company.sector)}
            </td>
            <td className={cn(wide, "px-2 text-muted-foreground")}>
              {sizeLabel(company.size)}
            </td>
            <td className={cn(wide, "px-2 text-muted-foreground")}>
              {company.owner_email}
            </td>
            <td className={cn(wide, "px-2 text-right tabular-nums")}>
              {company.nb_contacts ?? 0}
            </td>
            <td className={cn(wide, "px-2 text-right tabular-nums")}>
              {company.nb_deals ?? 0}
            </td>
            <td className={cn(wide, "px-2 text-muted-foreground")}>
              {company.created_at
                ? formatLocalizedDate(company.created_at, locale)
                : ""}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};
