import { FilterLiveForm, useTranslate } from "ra-core";
import { SearchInput } from "@/components/admin/search-input";

import { fieldContainerClass } from "../companies/CompanyFields";
import { OrganizationFilter } from "../ownership/OwnershipFilters";
import { OwnerFilterInput } from "../ownership/OwnerInput";

/** Search field, then the owner and organization filters, folded away until asked for. */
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
      <details>
        <summary className="flex h-[44px] cursor-pointer items-center text-sm font-semibold">
          {translate("crm.deals.filters")}
        </summary>
        <div className="flex flex-col gap-4 pt-2 [details:not([open])>&]:hidden md:flex-row md:flex-wrap md:gap-x-10 [&_button]:h-auto [&_button]:min-h-[44px] md:[&_button]:min-h-8 [&_button]:max-w-full [&_button]:whitespace-normal [&_button]:py-1 [&_button]:text-left">
          <FilterLiveForm>
            <div className="md:w-64">
              <OwnerFilterInput source="owner_id" />
            </div>
          </FilterLiveForm>
          <OrganizationFilter />
        </div>
      </details>
    </div>
  );
};
