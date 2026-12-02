import { useQueryClient } from "@tanstack/react-query";
import { useGetRecordRepresentation, type RaRecord } from "ra-core";
import { useCreateSuggestionContext } from "ra-core";
import { useWatch } from "react-hook-form";

import { ContactCreateSheet } from "../contacts/ContactCreateSheet";
import { contactOptionText } from "../misc/ContactOption";
import { DealMultiSelect } from "./DealMultiSelect";

const splitFullName = (fullName: string | undefined) => {
  const [first_name, ...rest] = (fullName ?? "").trim().split(/\s+/);
  return { first_name, last_name: rest.join(" ") };
};

/**
 * Contacts of a deal. A contact needs a form, so "Create ..." opens the contact
 * sheet, prefilled with what was typed and the company of the deal.
 */
export const DealContactsInput = () => {
  const getContactName = useGetRecordRepresentation("contacts");
  return (
    <DealMultiSelect
      label="resources.deals.fields.contact_ids"
      optionText={contactOptionText}
      inputText={getContactName}
      create={<CreateContact />}
      createItemLabel="resources.contacts.autocomplete.create_item"
      createLabel="resources.contacts.autocomplete.create_label"
    />
  );
};

const CreateContact = () => {
  const { filter, onCancel, onCreate } = useCreateSuggestionContext();
  const queryClient = useQueryClient();
  const company_id = useWatch({ name: "company_id" });

  const handleSuccess = (contact: RaRecord) => {
    queryClient.invalidateQueries({ queryKey: ["contacts_summary"] });
    onCreate(contact);
  };

  return (
    <ContactCreateSheet
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      defaultValues={{ ...splitFullName(filter), company_id }}
      mutationOptions={{ onSuccess: handleSuccess }}
      redirect={false}
    />
  );
};
