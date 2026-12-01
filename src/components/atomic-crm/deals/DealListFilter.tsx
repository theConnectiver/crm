import { FilterLiveForm, useTranslate } from "ra-core";
import { SearchInput } from "@/components/admin/search-input";
import { useIsMobile } from "@/hooks/use-mobile";

import { fieldContainerClass } from "../companies/CompanyFields";
import { OrganizationFilter, OwnerFilter } from "../ownership/OwnershipFilters";

/** Search field, then the owner and organization filters in a disclosure. */
export const DealListFilter = () => {
  const translate = useTranslate();
  const isMobile = useIsMobile();
  return (
    <div className="flex flex-col gap-2">
      <FilterLiveForm>
        <div className={`${fieldContainerClass} md:max-w-sm`}>
          <SearchInput
            source="q"
            aria-label={translate("crm.deals.search")}
            inputClassName="h-10 border-0 bg-transparent pl-3 outline-0 focus-visible:outline-0"
          />
        </div>
      </FilterLiveForm>
      <details open={!isMobile}>
        <summary className="flex h-11 cursor-pointer items-center text-sm font-semibold md:hidden">
          {translate("crm.deals.filters")}
        </summary>
        <div className="flex flex-col gap-4 pt-2 md:flex-row md:flex-wrap md:gap-x-10 md:pt-0 [&_button]:h-auto [&_button]:min-h-8 [&_button]:max-w-full [&_button]:whitespace-normal [&_button]:py-1 [&_button]:text-left">
          <OwnerFilter />
          <OrganizationFilter />
        </div>
      </details>
    </div>
  );
};
