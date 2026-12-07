import {
  FilterLiveForm,
  useGetManyAggregate,
  useListContext,
  useTranslate,
  type Identifier,
} from "ra-core";
import omit from "lodash/omit";
import { SearchInput } from "@/components/admin/search-input";
import { Chip, Chips } from "@/components/ui/segmented";

import { fieldContainerClass } from "../companies/CompanyFields";
import { ownerDisplayName } from "../ownership/ownerDisplayName";
import { useCurrentUser, useUsers } from "../ownership/useOwnership";
import { IconSelect } from "../misc/IconAction";
import type { Company, Deal } from "../types";

type Choice = { id: Identifier; label: string };

/**
 * One filter as a row of chips: the label, then one pill per choice. Pressing
 * a pill filters the list on `source`; pressing it again clears the filter.
 * One row on a phone (it scrolls inside itself, never the page), wrapped on a
 * computer.
 */
const FilterChipRow = ({
  source,
  label,
  choices,
}: {
  source: string;
  label: string;
  choices: Choice[];
}) => {
  const { filterValues, setFilters } = useListContext();
  if (choices.length === 0) return null;
  const current = filterValues[source];
  const toggle = (id: Identifier) => {
    const others = omit(filterValues, source);
    setFilters(
      current != null && String(current) === String(id)
        ? others
        : { ...others, [source]: id },
    );
  };
  return (
    <div
      role="group"
      aria-label={label}
      className="flex min-w-0 items-center gap-2"
    >
      <span
        aria-hidden="true"
        className="shrink-0 text-xs font-semibold text-muted-foreground"
      >
        {label}
      </span>
      <Chips className="-my-1 -ml-1 min-w-0 flex-1 flex-nowrap overflow-x-auto p-1 max-md:[scrollbar-width:none] md:flex-wrap md:overflow-visible">
        {choices.map((choice) => (
          <Chip
            key={choice.id}
            selected={current != null && String(current) === String(choice.id)}
            onClick={() => toggle(choice.id)}
            className="max-w-64"
          >
            <span className="min-w-0 truncate">{choice.label}</span>
          </Chip>
        ))}
      </Chips>
    </div>
  );
};

/** Responsable: "Moi" first, then the other users by their display name. */
const OwnerChips = () => {
  const translate = useTranslate();
  const me = useCurrentUser();
  const { users } = useUsers();
  const choices: Choice[] = [
    ...(me ? [{ id: me.id, label: translate("crm.common.me") }] : []),
    ...users
      .filter((user) => user.id !== me?.id)
      .map((user) => ({ id: user.id, label: ownerDisplayName(user) })),
  ];
  return (
    <FilterChipRow
      source="owner_id"
      label={translate("crm.ownership.owner")}
      choices={choices}
    />
  );
};

/**
 * Entreprise: one icon button (the system list opens on a phone) that filters
 * the board on a company of its deals. The company already chosen shows as a
 * pressed chip beside it, even when no deal is left, so the filter can always
 * be cleared.
 */
const CompanyFilter = () => {
  const translate = useTranslate();
  const { data, filterValues, setFilters } = useListContext<Deal>();
  const selected = filterValues.company_id as Identifier | undefined;
  const ids = [
    ...new Set([
      ...(data ?? []).map((deal) => deal.company_id),
      ...(selected != null ? [selected] : []),
    ]),
  ]
    .filter((id) => id != null)
    .map(Number);
  const { data: companies } = useGetManyAggregate<Company>(
    "companies",
    { ids },
    { enabled: ids.length > 0 },
  );
  const sorted = [...(companies ?? [])]
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  if (sorted.length === 0) return null;
  const choose = (value: string) => {
    const others = omit(filterValues, "company_id");
    setFilters(value === "" ? others : { ...others, company_id: value });
  };
  const chosen = sorted.find(
    (company) => String(company.id) === String(selected),
  );
  return (
    <div className="flex min-w-0 items-center gap-2">
      <IconSelect
        action="applyFilter"
        label={translate("resources.deals.fields.company_id")}
        value={selected != null ? String(selected) : ""}
        onChange={(event) => choose(event.target.value)}
      >
        <option value="">
          {translate("resources.deals.fields.company_id")}
        </option>
        {sorted.map((company) => (
          <option key={company.id} value={String(company.id)}>
            {company.name}
          </option>
        ))}
      </IconSelect>
      {chosen ? (
        <Chip selected onClick={() => choose("")} className="max-w-64">
          <span className="min-w-0 truncate">{chosen.name}</span>
        </Chip>
      ) : null}
    </div>
  );
};

/** Search field and the company filter on one line, then the Responsable chips. */
export const DealListFilter = () => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <FilterLiveForm>
          <div
            className={`${fieldContainerClass} md:w-80 max-md:[&_button]:size-11`}
          >
            <SearchInput
              source="q"
              aria-label={translate("crm.deals.search")}
              inputClassName="h-[44px] md:h-10 border-0 bg-transparent pl-3 pr-20 outline-0 focus-visible:outline-0"
            />
          </div>
        </FilterLiveForm>
        <CompanyFilter />
      </div>
      <OwnerChips />
    </div>
  );
};
