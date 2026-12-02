import { AutocompleteInput } from "@/components/admin/autocomplete-input";
import { ReferenceInput } from "@/components/admin/reference-input";
import { SelectInput } from "@/components/admin/select-input";
import { TextInput } from "@/components/admin/text-input";
import { required } from "ra-core";
import { DateTimeInput } from "@/components/admin";

import { useTaskTypeLabel } from "./useTaskTypeLabel";
import { contactOptionText } from "../misc/ContactOption";
import { useConfigurationContext } from "../root/ConfigurationContext";

// One focus outline per field: the field surface itself (border) carries it, as
// everywhere else (`ui/input.tsx`, `ui/textarea.tsx`, `ui/select.tsx`); the label
// and the form item around it draw none. 44 px touch targets below 760 px.
const formClass = [
  "flex flex-col gap-4",
  "max-[759px]:[&_[data-slot=select-trigger]]:h-11! max-[759px]:[&_input:not([type=hidden])]:h-11! max-[759px]:[&_button[data-slot=popover-trigger]]:h-11!",
].join(" ");

export const TaskFormContent = ({
  selectContact,
}: {
  selectContact?: boolean;
}) => {
  const { taskTypes } = useConfigurationContext();
  const typeLabel = useTaskTypeLabel();
  return (
    <div className={formClass}>
      <TextInput
        // focused by FormDrawer once open: autoFocus would fire while the drawer
        // still slides in, and iOS would scroll the form out of view
        data-autofocus
        source="text"
        validate={required()}
        multiline
        className="m-0"
        helperText={false}
      />
      {selectContact && (
        <ReferenceInput source="contact_id" reference="contacts_summary">
          <AutocompleteInput
            label="resources.tasks.fields.contact_id"
            optionText={contactOptionText}
            helperText={false}
            validate={required()}
            modal
          />
        </ReferenceInput>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <DateTimeInput
          source="due_date"
          helperText={false}
          validate={required()}
        />
        <SelectInput
          source="type"
          validate={required()}
          choices={taskTypes}
          optionText={typeLabel}
          optionValue="value"
          defaultValue="none"
          helperText={false}
        />
      </div>
    </div>
  );
};
