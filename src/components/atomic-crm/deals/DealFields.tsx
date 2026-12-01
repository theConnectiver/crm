import {
  FieldTitle,
  useInput,
  useResourceContext,
  type InputProps,
} from "ra-core";
import {
  FormControl,
  FormError,
  FormField,
  FormLabel,
} from "@/components/admin/form";
import { cn } from "@/lib/utils";

import { fieldContainerClass } from "../companies/CompanyFields";

const controlClass =
  "block w-full min-w-0 border-0 bg-transparent px-3 text-sm outline-0 focus:outline-0 focus-visible:outline-0 placeholder:text-muted-foreground";

type DealTextInputProps = InputProps & {
  type?: "text" | "number" | "date";
  multiline?: boolean;
  className?: string;
};

/**
 * Text, number or date field of the deal forms. One surface: the border and
 * the single focus outline belong to the wrapper (`:focus-within`), the native
 * control inside has neither.
 */
export const DealTextInput = ({
  type = "text",
  multiline,
  className,
  ...props
}: DealTextInputProps) => {
  const resource = useResourceContext(props);
  const { id, field, isRequired } = useInput({
    ...props,
    format: (value: unknown) => value ?? "",
    parse: (value: string) =>
      value === "" ? null : type === "number" ? Number(value) : value,
  });
  const control = multiline ? (
    <textarea
      {...field}
      value={field.value ?? ""}
      rows={4}
      className={cn(controlClass, "min-h-24 py-2")}
    />
  ) : (
    <input
      {...field}
      type={type}
      value={field.value ?? ""}
      min={type === "number" ? 0 : undefined}
      className={cn(controlClass, "h-[44px] md:h-10")}
    />
  );
  return (
    <FormField id={id} className={className} name={field.name}>
      <FormLabel>
        <FieldTitle
          label={props.label}
          source={props.source}
          resource={resource}
          isRequired={isRequired}
        />
      </FormLabel>
      <div className={fieldContainerClass} data-field={props.source}>
        <FormControl>{control}</FormControl>
      </div>
      <FormError />
    </FormField>
  );
};

type Choice = { id: string; name: string };

/** Native select of the deal forms; required, so it has no empty choice. */
export const DealSelectInput = ({
  choices,
  ...props
}: InputProps & { choices: Choice[] }) => {
  const resource = useResourceContext(props);
  const { id, field, isRequired } = useInput(props);
  return (
    <FormField id={id} name={field.name}>
      <FormLabel>
        <FieldTitle
          label={props.label}
          source={props.source}
          resource={resource}
          isRequired={isRequired}
        />
      </FormLabel>
      <div className={fieldContainerClass} data-field={props.source}>
        <FormControl>
          <select
            {...field}
            value={field.value ?? ""}
            className={cn(controlClass, "h-[44px] md:h-10")}
          >
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.name}
              </option>
            ))}
          </select>
        </FormControl>
      </div>
      <FormError />
    </FormField>
  );
};
