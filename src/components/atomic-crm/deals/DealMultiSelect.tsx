import { ChevronsUpDown } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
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
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { fieldContainerClass } from "../companies/CompanyFields";
import { ActionGlyph } from "../misc/IconAction";

type DealMultiSelectProps = Omit<InputProps, "source"> &
  Omit<SupportCreateSuggestionOptions, "handleChange" | "filter"> &
  Partial<Pick<InputProps, "source">> &
  ChoicesProps & {
    filterToQuery?: (searchText: string) => any;
    translateChoice?: boolean;
    inputText?: (option: any) => ReactNode;
  };

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const defaultFilterToQuery = (searchText: string) => ({ q: searchText });

/**
 * Multiple choice field of the deal forms (contacts, categories). It looks and
 * behaves like the company field next to it: one bordered surface, as the other
 * fields, that carries the single focus outline. The chosen names are removable
 * chips in that surface (no frame of their own); the search list is a popover
 * over the form, never a framed list inside the form.
 *
 * Keyboard: Enter, Space or the arrow keys open the list; the arrows move the
 * highlight; Enter picks or removes the highlighted choice; Escape closes and
 * gives the focus back to the field. Only the button is a combobox; the list is
 * a multiselectable listbox whose options expose what is chosen with
 * `aria-selected`, and the button's description announces the whole value.
 * Works inside a ReferenceArrayInput or with `choices`.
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
  const [activeIndex, setActiveIndex] = useState(0);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const values: unknown[] = Array.isArray(field.value) ? field.value : [];

  // While the user searches, the list holds the matches only: remember every
  // choice seen so the field keeps naming what is selected.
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
  const nameOf = (choice: any) => {
    const text = getInputText(choice);
    return typeof text === "string" ? text : String(getChoiceValue(choice));
  };

  const handleOpenChange = useEvent((isOpen: boolean) => {
    setOpen(isOpen);
    setActiveIndex(0);
    if (!isOpen) {
      setFilterValue("");
      if (isFromReference) setFilters(filterToQuery(""));
    }
  });

  const focusField = () =>
    surfaceRef.current
      ?.querySelector<HTMLElement>('[role="combobox"]')
      ?.focus();

  const setValues = (next: unknown[]) => field.onChange(next);

  const toggle = useEvent((choice: any) => {
    const value = getChoiceValue(choice);
    // a create item that returned nothing comes back as itself: not a value
    if (value === (createValue ?? "@@ra-create")) return;
    setFilterValue("");
    if (isFromReference) setFilters(filterToQuery(""));
    setValues(
      values.includes(value)
        ? values.filter((current) => current !== value)
        : [...values, value],
    );
  });

  const remove = (choice: any) => {
    const value = getChoiceValue(choice);
    setValues(values.filter((current) => current !== value));
    focusField();
  };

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
  const matches = (choice: any) => {
    if (isFromReference || filterValue === "") return true;
    const text = getChoiceText(choice);
    return (
      typeof text !== "string" ||
      normalize(text).includes(normalize(filterValue))
    );
  };
  const choices = [
    ...allChoices.filter(matches),
    ...(createItem ? [createItem] : []),
  ];
  const placeholder = translate("ra.action.search");
  const optionId = (choice: any) =>
    `${uniqueId}-option-${String(getChoiceValue(choice))}`;
  const activePos = Math.min(activeIndex, choices.length - 1);
  const active = choices[activePos];

  useEffect(() => {
    if (!open || !active) return;
    document
      .getElementById(optionId(active))
      ?.scrollIntoView?.({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIndex]);

  const move = (step: number) =>
    setActiveIndex((current) =>
      Math.max(0, Math.min(choices.length - 1, current + step)),
    );

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") move(1);
    else if (event.key === "ArrowUp") move(-1);
    else if (event.key === "Home") setActiveIndex(0);
    else if (event.key === "End") setActiveIndex(choices.length - 1);
    else if (event.key === "Enter") {
      if (active && !getOptionDisabled(active))
        handleChangeWithCreateSupport(active);
    } else return;
    event.preventDefault();
  };

  const onFieldKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (open || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    // keys bubble up from the chips' buttons too: only the combobox opens it
    if ((event.target as HTMLElement).getAttribute("role") !== "combobox")
      return;
    event.preventDefault();
    handleOpenChange(true);
  };

  const summary =
    selected.length === 0
      ? translate("crm.deals.none_selected")
      : translate("crm.deals.selected_summary", {
          smart_count: selected.length,
          names: selected.map(nameOf).join(", "),
        });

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
            ref={surfaceRef}
            onKeyDown={onFieldKeyDown}
            className={cn(
              fieldContainerClass,
              "relative min-h-[46px] md:min-h-[42px]",
            )}
            data-field={props.source ?? source}
          >
            <PopoverTrigger
              render={
                <FormControl>
                  <Button
                    variant="ghost"
                    role="combobox"
                    aria-haspopup="listbox"
                    aria-expanded={open}
                    aria-controls={`${uniqueId}-list`}
                    aria-labelledby={uniqueId}
                    aria-describedby={`${uniqueId}-summary`}
                    className="absolute inset-0 h-full w-full justify-between border-0 px-3 font-normal hover:bg-transparent focus-visible:outline-0 aria-expanded:bg-transparent"
                  >
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate text-left",
                        "text-muted-foreground",
                      )}
                    >
                      {selected.length === 0 ? placeholder : null}
                    </span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </FormControl>
              }
            />
            <span id={`${uniqueId}-summary`} className="sr-only">
              {summary}
            </span>
            {selected.length > 0 ? (
              <ul className="pointer-events-none relative z-10 flex min-h-[44px] flex-wrap items-center gap-x-1 py-0 pr-9 pl-3 text-sm md:min-h-10">
                {selected.map((choice) => (
                  <li
                    key={String(getChoiceValue(choice))}
                    className="flex items-center"
                  >
                    <span>{getInputText(choice)}</span>
                    <button
                      type="button"
                      aria-label={translate("crm.deals.remove_choice", {
                        name: nameOf(choice),
                      })}
                      onClick={() => remove(choice)}
                      className="pointer-events-auto flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-muted-foreground outline-0 hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-visible:text-foreground md:min-h-8 md:min-w-8"
                    >
                      <ActionGlyph
                        action="composerClose"
                        className="h-4 w-4"
                        aria-hidden
                      />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <PopoverContent className="w-(--anchor-width) max-w-(--anchor-width) gap-0 p-0">
            <input
              type="text"
              role="searchbox"
              aria-label={placeholder}
              aria-controls={`${uniqueId}-list`}
              aria-activedescendant={active ? optionId(active) : undefined}
              autoComplete="off"
              placeholder={placeholder}
              value={filterValue}
              onChange={(event) => {
                setFilterValue(event.target.value);
                setActiveIndex(0);
                if (isFromReference)
                  setFilters(filterToQuery(event.target.value));
              }}
              onKeyDown={onSearchKeyDown}
              className="h-11 w-full border-0 border-b border-input bg-transparent px-3 text-sm outline-0 placeholder:text-muted-foreground focus:border-ring md:h-10"
            />
            <div
              id={`${uniqueId}-list`}
              role="listbox"
              aria-multiselectable="true"
              aria-labelledby={uniqueId}
              className="max-h-72 overflow-y-auto p-1"
            >
              {choices.map((choice, position) => {
                const isChosen = values.includes(getChoiceValue(choice));
                const disabled = getOptionDisabled(choice);
                return (
                  <div
                    key={getChoiceValue(choice)}
                    id={optionId(choice)}
                    role="option"
                    aria-selected={isChosen}
                    aria-disabled={disabled || undefined}
                    data-active={position === activePos || undefined}
                    onMouseMove={() => setActiveIndex(position)}
                    onClick={() => {
                      if (!disabled) handleChangeWithCreateSupport(choice);
                    }}
                    className="flex min-h-[44px] cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm select-none aria-disabled:opacity-50 data-active:bg-muted md:min-h-8"
                  >
                    <ActionGlyph
                      action="copied"
                      className={cn(
                        "mr-2 h-4 w-4 shrink-0",
                        isChosen ? "opacity-100" : "opacity-0",
                      )}
                      aria-hidden
                    />
                    {getChoiceText(choice)}
                  </div>
                );
              })}
            </div>
            {choices.length === 0 ? (
              <p role="status" className="py-6 text-center text-sm">
                {translate("ra.navigation.no_results")}
              </p>
            ) : null}
          </PopoverContent>
        </Popover>
        <FormError />
      </FormField>
      {createElement}
    </>
  );
};
