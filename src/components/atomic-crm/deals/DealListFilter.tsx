import {
  FilterLiveForm,
  useGetList,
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
            className="max-w-64 justify-center max-md:min-w-11"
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
 * Entreprise: the companies of the deals on the board, by name. The company
 * already chosen stays in the row even when no deal is left, so the filter can
 * always be cleared.
 */
const CompanyChips = () => {
  const translate = useTranslate();
  const { filterValues } = useListContext<Deal>();
  const selected = filterValues.company_id as Identifier | undefined;
  // Every company that has deals, from a light dedicated query (names only
  // matter here), not from the deals loaded on the board.
  const { data: withDeals } = useGetList<Company>("companies", {
    pagination: { page: 1, perPage: 1000 },
    sort: { field: "name", order: "ASC" },
    filter: { "nb_deals@gt": 0 },
  });
  const { data: chosen } = useGetManyAggregate<Company>(
    "companies",
    { ids: [Number(selected)] },
    { enabled: selected != null },
  );
  const companies = [
    ...new Map(
      [...(withDeals ?? []), ...(chosen ?? [])]
        .filter(Boolean)
        .map((company) => [company.id, company]),
    ).values(),
  ];
  const choices: Choice[] = [...companies]
    .sort((a, b) => a.name.localeCompare(b.name, "fr"))
    .map((company) => ({ id: company.id, label: company.name }));
  return (
    <FilterChipRow
      source="company_id"
      label={translate("resources.deals.fields.company_id")}
      choices={choices}
    />
  );
};

/** Search field, then the Responsable and Entreprise chips. */
export const DealListFilter = () => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col gap-2">
      <FilterLiveForm>
        <div
          className={`${fieldContainerClass} md:max-w-sm max-md:[&_button]:size-11`}
        >
          <SearchInput
            source="q"
            aria-label={translate("crm.deals.search")}
            inputClassName="h-[44px] md:h-10 border-0 bg-transparent pl-3 pr-20 outline-0 focus-visible:outline-0"
          />
        </div>
      </FilterLiveForm>
      <OwnerChips />
      <CompanyChips />
    </div>
  );
};
