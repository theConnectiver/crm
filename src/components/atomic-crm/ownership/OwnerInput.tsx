import { useCreate, useNotify, useTranslate } from "ra-core";
import { AutocompleteInput } from "@/components/admin/autocomplete-input";
import { ReferenceInput } from "@/components/admin/reference-input";
import { useIsMobile } from "@/hooks/use-mobile";

import { useCurrentUser, type CrmUser } from "./useOwnership";

const userEmail = (user: CrmUser) => user.email;

/**
 * Owner picker: any CRM user. A new record defaults to the current user. The
 * options show the e-mail unless `optionText` says otherwise.
 */
export const OwnerInput = ({
  source = "owner_id",
  label = "crm.ownership.owner",
  optionText = userEmail,
}: {
  source?: string;
  label?: string;
  optionText?: (user: CrmUser) => string;
}) => {
  const isMobile = useIsMobile();
  const me = useCurrentUser();
  return (
    <ReferenceInput
      source={source}
      reference="users"
      sort={{ field: "email", order: "ASC" }}
      perPage={100}
    >
      <AutocompleteInput
        label={label}
        helperText={false}
        clearable
        modal={isMobile}
        optionText={optionText}
        defaultValue={me?.id}
      />
    </ReferenceInput>
  );
};

/** Organization picker with creation on the fly: no confirmation screen. */
export const OrganizationInput = ({
  source = "organization_id",
}: {
  source?: string;
}) => {
  const [create] = useCreate();
  const notify = useNotify();
  const isMobile = useIsMobile();
  const handleCreate = async (name?: string) => {
    if (!name) return;
    try {
      return await create(
        "organizations",
        { data: { name } },
        { returnPromise: true },
      );
    } catch {
      notify("crm.ownership.create_error", { type: "error" });
    }
  };
  return (
    <ReferenceInput
      source={source}
      reference="organizations"
      sort={{ field: "name", order: "ASC" }}
      perPage={25}
    >
      <AutocompleteInput
        label="crm.ownership.organization"
        helperText={false}
        clearable
        modal={isMobile}
        optionText="name"
        onCreate={handleCreate}
        createItemLabel="crm.ownership.create_item"
        createLabel="crm.ownership.create_label"
      />
    </ReferenceInput>
  );
};

/** Owner picker for a list filter: no default value, so nothing is narrowed until chosen. */
export const OwnerFilterInput = ({
  source = "owner_id",
}: {
  source?: string;
  alwaysOn?: boolean;
}) => {
  const isMobile = useIsMobile();
  const translate = useTranslate();
  return (
    <ReferenceInput
      source={source}
      reference="users"
      sort={{ field: "email", order: "ASC" }}
      perPage={100}
    >
      <AutocompleteInput
        label={false}
        helperText={false}
        clearable
        modal={isMobile}
        optionText={(user: CrmUser) => user.email}
        placeholder={translate("crm.ownership.owner")}
      />
    </ReferenceInput>
  );
};
