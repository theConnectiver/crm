import type { ReactNode } from "react";
import {
  FieldTitle,
  useChoicesContext,
  useInput,
  useResourceContext,
  useTranslate,
  type InputProps,
} from "ra-core";
import {
  FormControl,
  FormError,
  FormField,
  FormLabel,
} from "@/components/admin/form";
import { cn } from "@/lib/utils";

// One surface: the border and the single focus outline belong to the wrapper
// (`:focus-within`), the native control inside has neither.
export const fieldContainerClass =
  "rounded-md border border-input outline-0 focus-within:outline-2 focus-within:outline-ring has-aria-invalid:border-destructive";
const controlClass =
  "block w-full min-w-0 border-0 bg-transparent px-3 text-sm outline-0 focus:outline-0 focus-visible:outline-0 placeholder:text-muted-foreground";

type FieldProps = InputProps & {
  multiline?: boolean;
  className?: string;
  placeholder?: string;
};

export const CompanyTextInput = ({
  multiline,
  className,
  placeholder,
  ...props
}: FieldProps) => {
  const resource = useResourceContext(props);
  const { id, field, isRequired } = useInput(props);
  const control = multiline ? (
    <textarea
      {...field}
      value={field.value ?? ""}
      placeholder={placeholder}
      rows={4}
      className={cn(controlClass, "min-h-24 py-2")}
    />
  ) : (
    <input
      {...field}
      value={field.value ?? ""}
      placeholder={placeholder}
      className={cn(controlClass, "h-10")}
    />
  );
  return (
    <FormField id={id} className={className} name={field.name}>
      {props.label !== false && (
        <FormLabel>
          <FieldTitle
            label={props.label}
            source={props.source}
            resource={resource}
            isRequired={isRequired}
          />
        </FormLabel>
      )}
      <div className={fieldContainerClass} data-field={props.source}>
        <FormControl>{control}</FormControl>
      </div>
      <FormError />
    </FormField>
  );
};

type Choice = { id: string | number; name: ReactNode };

const NativeSelect = ({
  source,
  choices,
  label,
  className,
}: {
  source: string;
  choices: Choice[];
  label?: string;
  className?: string;
}) => {
  const resource = useResourceContext({});
  const translate = useTranslate();
  const { id, field, isRequired } = useInput({ source, label });
  return (
    <FormField id={id} className={className} name={field.name}>
      <FormLabel>
        <FieldTitle
          label={label}
          source={source}
          resource={resource}
          isRequired={isRequired}
        />
      </FormLabel>
      <div className={fieldContainerClass} data-field={source}>
        <FormControl>
          <select
            {...field}
            value={field.value ?? ""}
            onChange={(e) =>
              field.onChange(
                e.target.value === ""
                  ? null
                  : choices.find((c) => String(c.id) === e.target.value)?.id,
              )
            }
            className={cn(controlClass, "h-10")}
          >
            <option value="">{translate("crm.companies.none")}</option>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </FormControl>
      </div>
    </FormField>
  );
};

export const CompanySelectInput = NativeSelect;

/** Select fed by a surrounding `<ReferenceInput>`. */
export const CompanyReferenceSelect = ({
  source,
  label,
  optionText,
}: {
  source: string;
  label?: string;
  optionText: (record: any) => string;
}) => {
  const { allChoices = [] } = useChoicesContext();
  return (
    <NativeSelect
      source={source}
      label={label}
      choices={allChoices.map((r) => ({ id: r.id, name: optionText(r) }))}
    />
  );
};
