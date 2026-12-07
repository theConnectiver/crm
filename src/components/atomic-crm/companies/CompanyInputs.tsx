import type { ReactNode } from "react";
import { required, useRecordContext, useTranslate } from "ra-core";
import { ArrayInput } from "@/components/admin/array-input";
import { SimpleFormIterator } from "@/components/admin/simple-form-iterator";

import { OrganizationInput, OwnerInput } from "../ownership/OwnerInput";
import ImageEditorField from "../misc/ImageEditorField";
import { isLinkedinUrl } from "../misc/isLinkedInUrl";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Company } from "../types";
import { CompanySelectInput, CompanyTextInput } from "./CompanyFields";
import { getTranslatedCompanySizeLabel } from "./getTranslatedCompanySizeLabel";
import { useSectorLabel } from "./useSectorLabel";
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
  <div className="flex flex-col gap-4">
    <CompanyDisplayInputs />
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
      <div className="flex flex-col gap-4">
        <CompanyContactInputs />
        <CompanyContextInputs />
      </div>
      <div className="flex flex-col gap-4">
        <CompanyAddressInputs />
        <CompanyAdditionalInformationInputs />
      </div>
    </div>
  </div>
);

// Each section is one raised tile; the fields inside carry no frame of their own.
const Section = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <section className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-5 shadow-xs">
    <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
      {title}
    </h2>
    {children}
  </section>
);

const CompanyDisplayInputs = () => {
  const translate = useTranslate();
  const record = useRecordContext<Company>();
  return (
    <div className="flex flex-row items-start gap-4 rounded-2xl border border-border/60 bg-card p-5 shadow-xs max-md:[&_button]:min-h-11 max-md:[&_button]:min-w-11">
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
  const sectorLabel = useSectorLabel();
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
        choices={companySectors.map((s) => ({
          id: s.value,
          name: sectorLabel(s),
        }))}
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
    </Section>
  );
};
