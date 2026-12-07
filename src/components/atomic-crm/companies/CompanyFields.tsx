import { useId, type ReactNode } from "react";
import {
  FieldTitle,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

// One surface: the border and the single focus outline belong to the wrapper
// (`:focus-within`), the native control inside has neither.
export const fieldContainerClass =
  "rounded-[10px] border border-input bg-card outline-0 focus-within:outline-2 focus-within:outline-ring has-aria-invalid:border-destructive";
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
      className={cn(controlClass, "h-11 md:h-10")}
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

// "No choice" needs an item of its own, and an item cannot carry an empty
// value: a sentinel stands for it and is converted back to null on change.
const NONE_VALUE = "__none__";

// One surface: the trigger is the bordered control, with its own focus outline.
const ChoiceSelect = ({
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
  const labelId = useId();
  const { id, field, fieldState, isRequired } = useInput({ source, label });
  const items = [
    { value: NONE_VALUE, label: translate("crm.companies.none") },
    ...choices.map((c) => ({ value: String(c.id), label: c.name })),
  ];
  const selected =
    field.value == null || field.value === ""
      ? NONE_VALUE
      : String(field.value);
  return (
    <FormField id={id} className={className} name={field.name}>
      <FormLabel id={labelId}>
        <FieldTitle
          label={label}
          source={source}
          resource={resource}
          isRequired={isRequired}
        />
      </FormLabel>
      <Select
        value={selected}
        items={items}
        onValueChange={(value: string | null) =>
          field.onChange(
            !value || value === NONE_VALUE
              ? null
              : (choices.find((c) => String(c.id) === value)?.id ?? null),
          )
        }
      >
        <SelectTrigger
          className="w-full"
          aria-labelledby={labelId}
          aria-invalid={fieldState.invalid || undefined}
          data-field={source}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FormError />
    </FormField>
  );
};

export const CompanySelectInput = ChoiceSelect;
