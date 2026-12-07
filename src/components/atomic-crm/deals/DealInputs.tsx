import type { ReactNode } from "react";
import { required, useTranslate } from "ra-core";
import { ReferenceArrayInput } from "@/components/admin/reference-array-input";
import { ReferenceInput } from "@/components/admin/reference-input";

import { AutocompleteCompanyInput } from "../companies/AutocompleteCompanyInput.tsx";
import { OrganizationInput, OwnerInput } from "../ownership/OwnerInput";
import { DealContactsInput } from "./DealContactsInput";
import { DealDateInput, DealSelectInput, DealTextInput } from "./DealFields";
import { DealMultiSelect } from "./DealMultiSelect";
import { validateClosingDate } from "./dealUtils";
import { useDealCategories, useDealStages } from "./useDealPipeline";

// Sections are separated by a rule and space, never framed.
const Section = ({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) => (
  <section className="flex flex-col gap-4 border-t border-border pt-5 first:border-t-0 first:pt-0">
    {title ? (
      <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {title}
      </h2>
    ) : null}
    {children}
  </section>
);

export const DealInputs = () => {
  const translate = useTranslate();
  const { stages } = useDealStages();
  const categories = useDealCategories();
  return (
    <div className="flex flex-col gap-5 max-md:[&_button]:min-h-[44px] max-md:[&_button]:min-w-[44px] max-md:[&_input]:min-h-[44px]">
      <Section>
        <DealTextInput source="name" validate={required()} />
        <DealTextInput source="description" multiline />
      </Section>

      <Section title={translate("resources.deals.inputs.linked_to")}>
        <ReferenceInput source="company_id" reference="companies">
          <AutocompleteCompanyInput
            label="resources.deals.fields.company_id"
            validate={required()}
            modal
          />
        </ReferenceInput>
        <ReferenceArrayInput source="contact_ids" reference="contacts_summary">
          <DealContactsInput />
        </ReferenceArrayInput>
      </Section>

      <Section title={translate("resources.deals.field_categories.misc")}>
        <DealSelectInput
          source="stage"
          label="resources.deals.fields.stage"
          choices={stages.map((stage) => ({
            id: stage.value,
            name: stage.label,
          }))}
        />
        <DealTextInput source="amount" type="number" validate={required()} />
        <DealDateInput
          source="expected_closing_date"
          validate={validateClosingDate}
        />
        <DealMultiSelect
          source="categories"
          choices={categories}
          optionText="label"
          optionValue="value"
        />
        <OrganizationInput />
        <OwnerInput />
      </Section>
    </div>
  );
};
