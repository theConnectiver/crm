import { FieldTitle, required, useInput } from "ra-core";

import {
  FormControl,
  FormError,
  FormField,
  FormLabel,
} from "@/components/admin/form";
import { DateTimeField } from "@/components/ui/date-time-field";

/**
 * The due date of a task: the French 24 h date-time picker (quick chips
 * Aujourd'hui, Demain, Semaine prochaine, calendar, hour and minute cells),
 * wired to the form. The value is an ISO instant, as before.
 */
export const TaskDueDateInput = () => {
  const { field, id, isRequired } = useInput({
    source: "due_date",
    resource: "tasks",
    validate: required(),
  });

  return (
    <FormField id={id} name={field.name}>
      <FormLabel>
        <FieldTitle
          source="due_date"
          resource="tasks"
          isRequired={isRequired}
        />
      </FormLabel>
      <FormControl>
        <DateTimeField
          value={field.value || null}
          onChange={(value) => field.onChange(value ?? "")}
        />
      </FormControl>
      <FormError />
    </FormField>
  );
};
