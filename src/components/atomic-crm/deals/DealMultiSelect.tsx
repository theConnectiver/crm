import { Check, ChevronsUpDown } from "lucide-react";
import {
  Fragment,
  useCallback,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  FieldTitle,
  useChoices,
  useChoicesContext,
  useEvent,
  useGetRecordRepresentation,
  useInput,
  useSupportCreateSuggestion,
  useTranslate,
  type ChoicesProps,
  type InputProps,
  type SupportCreateSuggestionOptions,
} from "ra-core";
import {
  FormControl,
  FormError,
  FormField,
  FormLabel,
} from "@/components/admin/form";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { fieldContainerClass } from "../companies/CompanyFields";

type DealMultiSelectProps = Omit<InputProps, "source"> &
  Omit<SupportCreateSuggestionOptions, "handleChange" | "filter"> &
  Partial<Pick<InputProps, "source">> &
  ChoicesProps & {
    filterToQuery?: (searchText: string) => any;
    translateChoice?: boolean;
    inputText?: (option: any) => ReactNode;
  };

const defaultFilterToQuery = (searchText: string) => ({ q: searchText });

/**
 * Multiple choice field of the deal forms (contacts, categories). It looks and
 * behaves like the company field next to it: one bordered surface, as the other
 * fields, that carries the single focus outline, with the chosen names and a chevron, and the search list in a popover over the form,
 * never a framed list inside the form. Works inside a ReferenceArrayInput or
 * with `choices`.
 */
export const DealMultiSelect = (props: DealMultiSelectProps) => {
  const {
    filterToQuery = defaultFilterToQuery,
    inputText,
    create,
    createValue,
    createLabel,
    createHintValue,
    createItemLabel,
    onCreate,
    optionText,
  } = props;
  const {
    allChoices = [],
    source,
    resource,
    isFromReference,
    setFilters,
  } = useChoicesContext(props);
  const { id, field, isRequired } = useInput({ ...props, source });
  const translate = useTranslate();
  const uniqueId = useId();
  const getRecordRepresentation = useGetRecordRepresentation(resource);
  const { getChoiceText, getChoiceValue } = useChoices({
    optionText:
      optionText ?? (isFromReference ? getRecordRepresentation : "name"),
    optionValue: props.optionValue ?? "id",
    disableValue: props.disableValue,
    translateChoice: props.translateChoice ?? !isFromReference,
    createValue,
    createHintValue,
  });

  const [open, setOpen] = useState(false);
  const [filterValue, setFilterValue] = useState("");
  const values: unknown[] = Array.isArray(field.value) ? field.value : [];

  // While the user searches, the list holds the matches only: remember every
  // choice seen so the button keeps naming what is selected.
  const seen = useRef(new Map<unknown, any>());
  allChoices.forEach((choice) =>
    seen.current.set(getChoiceValue(choice), choice),
  );
  const selected = values
    .map((value) => seen.current.get(value))
    .filter((choice) => choice !== undefined);

  const getInputText = useCallback(
    (choice: any) => (inputText ? inputText(choice) : getChoiceText(choice)),
    [inputText, getChoiceText],
  );

  const handleOpenChange = useEvent((isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) {
      setFilterValue("");
      if (isFromReference) setFilters(filterToQuery(""));
    }
  });

  const toggle = useEvent((choice: any) => {
    const value = getChoiceValue(choice);
    // a create item that returned nothing comes back as itself: not a value
    if (value === (createValue ?? "@@ra-create")) return;
    setFilterValue("");
    if (isFromReference) setFilters(filterToQuery(""));
    field.onChange(
      values.includes(value)
        ? values.filter((current) => current !== value)
        : [...values, value],
    );
  });

  const {
    getCreateItem,
    handleChange: handleChangeWithCreateSupport,
    createElement,
    getOptionDisabled,
  } = useSupportCreateSuggestion({
    create,
    createLabel,
    createValue,
    createHintValue,
    createItemLabel,
    onCreate,
    handleChange: toggle,
    optionText,
    filter: filterValue,
  });

  const createItem =
    (create || onCreate) && (filterValue !== "" || createLabel)
      ? getCreateItem(filterValue)
      : null;
  const choices = createItem ? [...allChoices, createItem] : allChoices;
  const placeholder = translate("ra.action.search");

  return (
    <>
      <FormField id={id} name={field.name}>
        <FormLabel id={uniqueId}>
          <FieldTitle
            label={props.label}
            source={props.source ?? source}
            resource={resource}
            isRequired={isRequired}
          />
        </FormLabel>
        <Popover open={open} onOpenChange={handleOpenChange} modal>
          <div
            className={fieldContainerClass}
            data-field={props.source ?? source}
          >
            <PopoverTrigger
              render={
                <FormControl>
                  <Button
                    variant="ghost"
                    role="combobox"
                    aria-expanded={open}
                    aria-labelledby={uniqueId}
                    className="h-auto min-h-[44px] w-full border-0 justify-between py-1.75 font-normal hover:bg-transparent focus-visible:outline-0 aria-expanded:bg-transparent md:min-h-10"
                  >
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate text-left",
                        selected.length === 0 && "text-muted-foreground",
                      )}
                    >
                      {selected.length === 0
                        ? placeholder
                        : selected.map((choice, position) => (
                            <Fragment key={String(getChoiceValue(choice))}>
                              {position > 0 ? ", " : null}
                              {getInputText(choice)}
                            </Fragment>
                          ))}
                    </span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </FormControl>
              }
            />
          </div>
          <PopoverContent className="w-full max-w-(--anchor-width) p-0">
            <Command shouldFilter={!isFromReference}>
              <CommandInput
                placeholder={placeholder}
                value={filterValue}
                onValueChange={(filter) => {
                  setFilterValue(filter);
                  if (isFromReference) setFilters(filterToQuery(filter));
                }}
              />
              <CommandList>
                <CommandEmpty>
                  {translate("ra.navigation.no_results")}
                </CommandEmpty>
                <CommandGroup>
                  {choices.map((choice) => {
                    const isCreateItem =
                      !!createItem && choice?.id === createItem.id;
                    const text = getChoiceText(choice);
                    return (
                      <CommandItem
                        key={getChoiceValue(choice)}
                        value={
                          isCreateItem
                            ? `?${filterValue}?`
                            : String(getChoiceValue(choice))
                        }
                        keywords={
                          isCreateItem || typeof text !== "string"
                            ? undefined
                            : [text]
                        }
                        disabled={getOptionDisabled(choice)}
                        onSelect={() => handleChangeWithCreateSupport(choice)}
                      >
                        <Check
                          className={cn(
                            "mr-2 h-4 w-4",
                            values.includes(getChoiceValue(choice))
                              ? "opacity-100"
                              : "opacity-0",
                          )}
                        />
                        {text}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        <FormError />
      </FormField>
      {createElement}
    </>
  );
};
