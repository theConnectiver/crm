import { Building, Truck, Users } from "lucide-react";
import { FilterLiveForm, useGetIdentity, useTranslate } from "ra-core";
import { ToggleFilterButton } from "@/components/admin/toggle-filter-button";
import { SearchInput } from "@/components/admin/search-input";

import { FilterCategory } from "../filters/FilterCategory";
import { OrganizationFilter, OwnerFilter } from "../ownership/OwnershipFilters";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { AccountManagerFilter } from "../sales/AccountManagerInput";
import { useIsMobile } from "@/hooks/use-mobile";
import { fieldContainerClass } from "./CompanyFields";
import { getTranslatedCompanySizeLabel } from "./getTranslatedCompanySizeLabel";
import { sizes } from "./sizes";

export const CompanyListFilter = () => {
  const { identity } = useGetIdentity();
  const { companySectors } = useConfigurationContext();
  const translate = useTranslate();
  const isMobile = useIsMobile();
  const translatedSizes = sizes.map((size) => ({
    ...size,
    name: getTranslatedCompanySizeLabel(size, translate),
  }));
  return (
    <div className="flex w-full min-w-0 flex-col gap-4 md:w-52 md:min-w-52">
      <FilterLiveForm>
        <div className={fieldContainerClass}>
          <SearchInput
            source="q"
            aria-label={translate("crm.companies.search")}
            placeholder={translate("crm.companies.search")}
            inputClassName="h-10 border-0 bg-transparent pl-3 outline-0 focus-visible:outline-0"
          />
        </div>
      </FilterLiveForm>
      <details open={!isMobile} className="flex flex-col gap-6">
        <summary className="flex h-11 cursor-pointer items-center text-sm font-semibold md:hidden">
          {translate("crm.companies.filters")}
        </summary>
        <div className="flex flex-col gap-6 pt-2 md:pt-0">
          <FilterCategory
            icon={<Building className="h-4 w-4" />}
            label="resources.companies.fields.size"
          >
            {translatedSizes.map((size) => (
              <ToggleFilterButton
                className="w-full justify-between"
                label={size.name}
                key={size.name}
                value={{ size: size.id }}
              />
            ))}
          </FilterCategory>

          <FilterCategory
            icon={<Truck className="h-4 w-4" />}
            label="resources.companies.fields.sector"
          >
            {companySectors.map((sector) => (
              <ToggleFilterButton
                className="w-full justify-between"
                label={sector.label}
                key={sector.value}
                value={{ sector: sector.value }}
              />
            ))}
          </FilterCategory>

          <FilterCategory
            icon={<Users className="h-4 w-4" />}
            label="resources.companies.fields.sales_id"
          >
            <ToggleFilterButton
              className="w-full justify-between"
              label={translate("crm.common.me")}
              value={{ sales_id: identity?.id }}
            />
            <AccountManagerFilter className="w-full justify-between" />
          </FilterCategory>
          <OwnerFilter />
          <OrganizationFilter />
        </div>
      </details>
    </div>
  );
};
