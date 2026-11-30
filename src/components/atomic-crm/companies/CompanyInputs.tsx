import type { ReactNode } from "react";
import { required, useRecordContext, useTranslate } from "ra-core";
import { ReferenceInput } from "@/components/admin/reference-input";
import { ArrayInput } from "@/components/admin/array-input";
import { SimpleFormIterator } from "@/components/admin/simple-form-iterator";

import { OrganizationInput, OwnerInput } from "../ownership/OwnerInput";
import ImageEditorField from "../misc/ImageEditorField";
import { isLinkedinUrl } from "../misc/isLinkedInUrl";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Company, Sale } from "../types";
import {
  CompanyReferenceSelect,
  CompanySelectInput,
  CompanyTextInput,
} from "./CompanyFields";
import { getTranslatedCompanySizeLabel } from "./getTranslatedCompanySizeLabel";
import { sizes } from "./sizes";

const isUrl = (url: string) => {
  if (!url) return;
  const UrlRegex = new RegExp(
    /^(http:\/\/www\.|https:\/\/www\.|http:\/\/|https:\/\/)?[a-z0-9]+([-.]{1}[a-z0-9]+)*\.[a-z]{2,63}(:[0-9]{1,5})?(\/.*)?$/i,
  );
  if (!UrlRegex.test(url)) {
    return {
      message: "crm.validation.invalid_url",
      args: { _: "Must be a valid URL" },
    };
  }
};

export const CompanyInputs = () => (
  <div className="flex flex-col gap-5">
    <CompanyDisplayInputs />
    <div className="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
      <div className="flex flex-col gap-5">
        <CompanyContactInputs />
        <CompanyContextInputs />
      </div>
      <div className="flex flex-col gap-5">
        <CompanyAddressInputs />
        <CompanyAdditionalInformationInputs />
      </div>
    </div>
  </div>
);

// Sections are separated by a rule and space, never framed.
const Section = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <section className="flex flex-col gap-4 border-t border-border pt-5">
    <h2 className="text-base font-semibold">{title}</h2>
    {children}
  </section>
);

const CompanyDisplayInputs = () => {
  const translate = useTranslate();
  const record = useRecordContext<Company>();
  return (
    <div className="flex flex-row items-start gap-4">
      <ImageEditorField
        source="logo"
        type="avatar"
        width={60}
        height={60}
        emptyText={record?.name?.charAt(0)}
        linkPosition="bottom"
      />
      <CompanyTextInput
        source="name"
        className="w-full"
        validate={required()}
        placeholder={translate("resources.companies.fields.name", {
          _: "Company name",
        })}
      />
    </div>
  );
};

const CompanyContactInputs = () => {
  const translate = useTranslate();
  return (
    <Section
      title={translate("resources.companies.field_categories.contact", {
        _: "Company info",
      })}
    >
      <CompanyTextInput source="website" validate={isUrl} />
      <CompanyTextInput source="linkedin_url" validate={isLinkedinUrl} />
      <CompanyTextInput source="phone_number" />
    </Section>
  );
};

const CompanyContextInputs = () => {
  const translate = useTranslate();
  const { companySectors } = useConfigurationContext();
  const translatedSizes = sizes.map((size) => ({
    ...size,
    name: getTranslatedCompanySizeLabel(size, translate),
  }));
  return (
    <Section
      title={translate("resources.companies.field_categories.context", {
        _: "Context",
      })}
    >
      <CompanySelectInput
        source="sector"
        choices={companySectors.map((s) => ({ id: s.value, name: s.label }))}
      />
      <CompanySelectInput source="size" choices={translatedSizes} />
      <CompanyTextInput source="revenue" />
      <CompanyTextInput source="tax_identifier" />
    </Section>
  );
};

const CompanyAddressInputs = () => {
  const translate = useTranslate();
  return (
    <Section
      title={translate("resources.companies.field_categories.address", {
        _: "Address",
      })}
    >
      <CompanyTextInput source="address" />
      <CompanyTextInput source="city" />
      <CompanyTextInput source="zipcode" />
      <CompanyTextInput source="state_abbr" />
      <CompanyTextInput source="country" />
    </Section>
  );
};

const CompanyAdditionalInformationInputs = () => {
  const translate = useTranslate();
  return (
    <Section
      title={translate("resources.companies.field_categories.additional_info", {
        _: "Additional information",
      })}
    >
      <CompanyTextInput source="description" multiline />
      <ArrayInput source="context_links" helperText={false}>
        <SimpleFormIterator disableReordering fullWidth getItemLabel={false}>
          <CompanyTextInput source="" label={false} validate={isUrl} />
        </SimpleFormIterator>
      </ArrayInput>
      <OrganizationInput />
      <OwnerInput />
      <ReferenceInput
        source="sales_id"
        reference="sales"
        filter={{
          "disabled@neq": true,
        }}
      >
        <CompanyReferenceSelect source="sales_id" optionText={saleOption} />
      </ReferenceInput>
    </Section>
  );
};

const saleOption = (choice: Sale) => `${choice.first_name} ${choice.last_name}`;
