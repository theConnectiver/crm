import {
  email,
  required,
  useGetOne,
  useRecordContext,
  useSimpleFormIteratorItem,
  useTranslate,
  useUpdate,
  useNotify,
} from "ra-core";
import { useEffect } from "react";
import type { FocusEvent, ClipboardEventHandler } from "react";
import { useFormContext, useFormState, useWatch } from "react-hook-form";
import { Separator } from "@/components/ui/separator";
import { BooleanInput } from "@/components/admin/boolean-input";
import { ReferenceInput } from "@/components/admin/reference-input";
import { TextInput } from "@/components/admin/text-input";
import { RadioButtonGroupInput } from "@/components/admin/radio-button-group-input";
import { SelectInput } from "@/components/admin/select-input";
import { ArrayInput } from "@/components/admin/array-input";
import {
  RemoveItemButton,
  SimpleFormIterator,
} from "@/components/admin/simple-form-iterator";

import { isLinkedinUrl } from "../misc/isLinkedInUrl";
import { StatusSelector } from "../notes";
import type { Contact } from "../types";
import { OwnerInput } from "../ownership/OwnerInput";
import { ownerDisplayName } from "../ownership/ownerDisplayName";
import { Avatar } from "./Avatar";
import { AutocompleteCompanyInput } from "../companies/AutocompleteCompanyInput.tsx";
import {
  contactGender,
  translateContactGenderLabel,
  translatePersonalInfoTypeLabel,
} from "./contactModel.ts";

// The two columns appear by the width of the form's own box (container query),
// not of the window: the side navigation and the create page's right margin
// take a variable share, and each column needs room for an e-mail field and
// its type.
/** Row remove button with a name that says which row it removes. */
const RemoveRowButton = ({ labelKey }: { labelKey: string }) => {
  const translate = useTranslate();
  const { index } = useSimpleFormIteratorItem();
  return (
    <RemoveItemButton
      className="size-11 md:size-9"
      aria-label={translate(labelKey, { number: index + 1 })}
    />
  );
};

/**
 * The organisation is not asked in the form: it follows the chosen company.
 * `organization_id` stays a hidden form value. When the user picks a company
 * that has an organisation, that organisation is written to the form; a company
 * without one never clears the contact's current value, and an untouched
 * company field (an edit that just opened) never overwrites it.
 */
const CompanyOrganizationSync = () => {
  const { getValues, setValue } = useFormContext();
  const companyId = useWatch({ name: "company_id" });
  const { dirtyFields } = useFormState({ name: "company_id" });
  const { data: company } = useGetOne(
    "companies",
    { id: companyId },
    { enabled: companyId != null && companyId !== "" },
  );
  const organizationId = dirtyFields.company_id
    ? company?.organization_id
    : undefined;
  useEffect(() => {
    if (organizationId == null) return;
    if (getValues("organization_id") === organizationId) return;
    setValue("organization_id", organizationId, { shouldDirty: true });
  }, [organizationId, getValues, setValue]);
  return null;
};

export const ContactInputs = () => (
  <div className="@container">
    <CompanyOrganizationSync />
    <div className="flex flex-col gap-2 p-1 relative @2xl:static">
      <div className="absolute top-0 right-1 @2xl:static">
        <Avatar />
      </div>
      <div className="flex gap-10 flex-col @2xl:flex-row @2xl:gap-6">
        <div className="flex flex-col gap-10 flex-1 min-w-0">
          <ContactIdentityInputs />
          <ContactPositionInputs />
        </div>
        <Separator
          orientation="vertical"
          className="hidden flex-shrink-0 @2xl:block"
        />
        <div className="flex flex-col gap-10 flex-1 min-w-0">
          <ContactPersonalInformationInputs />
          <ContactMiscInputs />
        </div>
      </div>
    </div>
  </div>
);

const ContactIdentityInputs = () => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col gap-4">
      <h6 className="text-lg font-semibold">
        {translate("resources.contacts.field_categories.identity")}
      </h6>
      <RadioButtonGroupInput
        label={false}
        row
        source="gender"
        choices={contactGender}
        helperText={false}
        optionText={(choice) => translateContactGenderLabel(choice, translate)}
        translateChoice={false}
        optionValue="value"
        defaultValue={contactGender[0].value}
      />
      <TextInput source="first_name" validate={required()} helperText={false} />
      <TextInput source="last_name" validate={required()} helperText={false} />
    </div>
  );
};

const ContactPositionInputs = () => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col gap-4">
      <h6 className="text-lg font-semibold">
        {translate("resources.contacts.field_categories.position")}
      </h6>
      <TextInput source="title" helperText={false} />
      <ReferenceInput source="company_id" reference="companies" perPage={10}>
        <AutocompleteCompanyInput label="resources.contacts.fields.company_id" />
      </ReferenceInput>
    </div>
  );
};

const ContactPersonalInformationInputs = () => {
  const translate = useTranslate();
  const { getValues, setValue } = useFormContext();
  const personalInfoTypes = [
    {
      id: "Work",
      name: translatePersonalInfoTypeLabel("Work", translate),
    },
    {
      id: "Home",
      name: translatePersonalInfoTypeLabel("Home", translate),
    },
    {
      id: "Other",
      name: translatePersonalInfoTypeLabel("Other", translate),
    },
  ];

  // set first and last name based on email
  const handleEmailChange = (email: string) => {
    const { first_name, last_name } = getValues();
    if (first_name || last_name || !email) return;
    const [first, last] = email.split("@")[0].split(".");
    setValue("first_name", first.charAt(0).toUpperCase() + first.slice(1));
    setValue(
      "last_name",
      last ? last.charAt(0).toUpperCase() + last.slice(1) : "",
    );
  };

  const handleEmailPaste: ClipboardEventHandler<
    HTMLTextAreaElement | HTMLInputElement
  > = (e) => {
    const email = e.clipboardData?.getData("text/plain");
    handleEmailChange(email);
  };

  const handleEmailBlur = (
    e: FocusEvent<HTMLTextAreaElement | HTMLInputElement>,
  ) => {
    const email = e.target.value;
    handleEmailChange(email);
  };

  return (
    <div className="flex flex-col gap-4">
      <h6 className="text-lg font-semibold">
        {translate("resources.contacts.field_categories.personal_info")}
      </h6>
      <ArrayInput source="email_jsonb" helperText={false}>
        <SimpleFormIterator
          inline
          disableReordering
          disableClear
          removeButton={
            <RemoveRowButton labelKey="crm.contact_records.remove_email" />
          }
          className="[&>ul>li]:border-b-0 [&>ul>li]:pb-0"
        >
          <TextInput
            source="email"
            className="w-full"
            helperText={false}
            label={false}
            placeholder={translate("resources.contacts.fields.email")}
            aria-label={translate("crm.contact_records.email_label")}
            validate={email()}
            onPaste={handleEmailPaste}
            onBlur={handleEmailBlur}
          />
          <SelectInput
            source="type"
            helperText={false}
            label="crm.contact_records.type_label"
            optionText="name"
            choices={personalInfoTypes}
            defaultValue="Work"
            className="w-32 min-w-32 [&_[data-slot=form-label]]:sr-only"
          />
        </SimpleFormIterator>
      </ArrayInput>
      <ArrayInput source="phone_jsonb" helperText={false}>
        <SimpleFormIterator
          inline
          disableReordering
          disableClear
          removeButton={
            <RemoveRowButton labelKey="crm.contact_records.remove_phone" />
          }
          className="[&>ul>li]:border-b-0 [&>ul>li]:pb-0"
        >
          <TextInput
            source="number"
            className="w-full"
            helperText={false}
            label={false}
            placeholder={translate("resources.contacts.fields.phone_number")}
            aria-label={translate("resources.contacts.fields.phone_number")}
          />
          <SelectInput
            source="type"
            helperText={false}
            label="crm.contact_records.type_label"
            optionText="name"
            choices={personalInfoTypes}
            defaultValue="Work"
            className="w-32 min-w-32 [&_[data-slot=form-label]]:sr-only"
          />
        </SimpleFormIterator>
      </ArrayInput>
      <TextInput
        source="linkedin_url"
        helperText={false}
        validate={isLinkedinUrl}
      />
    </div>
  );
};

const ContactMiscInputs = () => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col gap-4">
      <h6 className="text-lg font-semibold">
        {translate("resources.contacts.field_categories.misc")}
      </h6>
      <TextInput source="background" multiline helperText={false} />
      <BooleanInput source="has_newsletter" helperText={false} />
      <OwnerInput
        label="crm.contact_records.account_manager"
        optionText={ownerDisplayName}
      />
    </div>
  );
};

export const ContactStatusSelector = () => {
  const record = useRecordContext<Contact>();
  const [update] = useUpdate<Contact>();
  const notify = useNotify();
  if (!record) return null;

  const handleStatusChange = (nextStatus: string) => {
    if (nextStatus === record?.status) return;

    update(
      "contacts",
      {
        id: record.id,
        data: { status: nextStatus },
        previousData: record,
      },
      {
        mutationMode: "optimistic",
        onError: (error) => {
          notify(
            typeof error === "string"
              ? error
              : error?.message || "ra.notification.http_error",
            {
              type: "error",
              messageArgs: {
                _: typeof error === "string" ? error : error?.message,
              },
            },
          );
        },
      },
    );
  };

  return (
    <div className="[&_button]:w-auto">
      <StatusSelector
        status={record?.status}
        setStatus={handleStatusChange}
        triggerClassName="w-full"
      />
    </div>
  );
};
