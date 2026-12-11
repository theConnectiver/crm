import { Building, ChevronDown, Truck } from "lucide-react";
import { FilterLiveForm, useTranslate } from "ra-core";
import { ToggleFilterButton } from "@/components/admin/toggle-filter-button";
import { SearchInput } from "@/components/admin/search-input";

import { FilterCategory } from "../filters/FilterCategory";
import { OrganizationFilter, OwnerFilter } from "../ownership/OwnershipFilters";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { useSectorLabel } from "./useSectorLabel";
import { useIsMobile } from "@/hooks/use-mobile";
import { fieldContainerClass } from "./CompanyFields";
import { getTranslatedCompanySizeLabel } from "./getTranslatedCompanySizeLabel";
import { sizes } from "./sizes";

export const CompanyListFilter = () => {
  const { companySectors } = useConfigurationContext();
  const translate = useTranslate();
  const isMobile = useIsMobile();
  const sectorLabel = useSectorLabel();
  const translatedSizes = sizes.map((size) => ({
    ...size,
    name: getTranslatedCompanySizeLabel(size, translate),
  }));
  return (
    <div className="flex w-full min-w-0 flex-col gap-4 md:sticky md:top-4 md:max-h-[calc(100dvh-2rem)] md:w-52 md:min-w-52 md:overflow-y-auto md:pr-1">
      <FilterLiveForm>
        <div className={fieldContainerClass}>
          <SearchInput
            source="q"
            aria-label={translate("crm.companies.search")}
            inputClassName="h-10 border-0 bg-transparent pl-3 outline-0 focus-visible:outline-0"
          />
        </div>
      </FilterLiveForm>
      <details
        open={!isMobile}
        className="group flex flex-col open:gap-3 md:gap-6"
      >
        <summary className="flex h-11 cursor-pointer items-center justify-between gap-2 text-sm font-semibold md:hidden">
          {translate("crm.companies.filters")}
          <ChevronDown
            aria-hidden="true"
            className="size-5 text-muted-foreground transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="flex min-w-0 flex-col gap-6 pt-2 [details:not([open])>&]:hidden md:pt-0 [&_button]:h-auto [&_button]:min-h-11 md:[&_button]:min-h-8 [&_button]:max-w-full [&_button]:whitespace-normal [&_button]:py-1 [&_button]:text-left">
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
                label={sectorLabel(sector)}
                key={sector.value}
                value={{ sector: sector.value }}
              />
            ))}
          </FilterCategory>

          <OwnerFilter />
          <OrganizationFilter />
        </div>
      </details>
    </div>
  );
};
