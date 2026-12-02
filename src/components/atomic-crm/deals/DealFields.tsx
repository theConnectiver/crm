import { ChevronsUpDown } from "lucide-react";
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
import { cn } from "@/lib/utils";

import { fieldContainerClass } from "../companies/CompanyFields";
import { formatClosingDateInput, parseClosingDateInput } from "./dealUtils";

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

/**
 * Closing date, typed as jj/mm/aaaa whatever the language of the browser (a
 * native date field follows the browser, which showed mm/dd/yyyy). The form
 * keeps the ISO date the server stores.
 */
export const DealDateInput = (props: InputProps) => {
  const resource = useResourceContext(props);
  const translate = useTranslate();
  const { id, field, isRequired } = useInput({
    ...props,
    format: formatClosingDateInput,
    parse: parseClosingDateInput,
  });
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
          <input
            {...field}
            type="text"
            autoComplete="off"
            placeholder={translate("crm.deals.date_placeholder")}
            value={field.value ?? ""}
            className={cn(controlClass, "h-[44px] md:h-10")}
          />
        </FormControl>
      </div>
      <FormError />
    </FormField>
  );
};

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
      <div
        className={cn(fieldContainerClass, "relative")}
        data-field={props.source}
      >
        <FormControl>
          <select
            {...field}
            value={field.value ?? ""}
            className={cn(
              controlClass,
              "h-[44px] appearance-none pr-9 md:h-10",
            )}
          >
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.name}
              </option>
            ))}
          </select>
        </FormControl>
        <ChevronsUpDown
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 opacity-50"
        />
      </div>
      <FormError />
    </FormField>
  );
};
