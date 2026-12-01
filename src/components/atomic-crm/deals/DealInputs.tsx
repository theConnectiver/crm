import type { ReactNode } from "react";
import { required, useTranslate } from "ra-core";
import { AutocompleteArrayInput } from "@/components/admin/autocomplete-array-input";
import { ReferenceArrayInput } from "@/components/admin/reference-array-input";
import { ReferenceInput } from "@/components/admin/reference-input";

import { AutocompleteCompanyInput } from "../companies/AutocompleteCompanyInput.tsx";
import { AutocompleteContactInput } from "../contacts/AutocompleteContactInput.tsx";
import { OrganizationInput, OwnerInput } from "../ownership/OwnerInput";
import { DealSelectInput, DealTextInput } from "./DealFields";
import { validateClosingDate } from "./dealUtils";
import { useDealCategories, useDealStages } from "./useDealPipeline";

// The shared multi-select roots a popover-coloured, rounded box (4 px padding, `form-control` slot) around
// its own bordered field, and bordered chips inside it. One surface here: no
// padding or background on the wrapper, the field aligned with the others, the
// chips plain text, and the focus outline of the other fields.
const arrayFieldClass =
  "[&_[data-slot=form-control]]:rounded-none! [&_[data-slot=form-control]]:bg-transparent [&_[data-slot=form-control]]:p-0 [&_.group]:min-h-[44px] md:[&_.group]:min-h-10 [&_.group]:rounded-md [&_.group:focus-within]:border-input [&_.group:focus-within]:ring-0 [&_.group:focus-within]:outline-2 [&_.group:focus-within]:outline-ring [&_[data-slot=badge]]:border-0 [&_[data-slot=badge]]:bg-transparent [&_[data-slot=badge]]:px-0";

// Sections are separated by a rule and space, never framed.
const Section = ({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) => (
  <section className="flex flex-col gap-4 border-t border-border pt-5 first:border-t-0 first:pt-0">
    {title ? <h2 className="text-base font-semibold">{title}</h2> : null}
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
        <div data-field="contact_ids" className={arrayFieldClass}>
          <ReferenceArrayInput
            source="contact_ids"
            reference="contacts_summary"
          >
            <AutocompleteContactInput label="resources.deals.fields.contact_ids" />
          </ReferenceArrayInput>
        </div>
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
        <DealTextInput
          source="expected_closing_date"
          type="date"
          validate={validateClosingDate}
        />
        <div data-field="categories" className={arrayFieldClass}>
          <AutocompleteArrayInput
            source="categories"
            choices={categories}
            optionText="label"
            optionValue="value"
            helperText={false}
          />
        </div>
        <OrganizationInput />
        <OwnerInput />
      </Section>
    </div>
  );
};
