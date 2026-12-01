import { useListContext, useNotify, useTranslate } from "ra-core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Columns3, Bookmark, Trash2 } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import {
  GRID_COLUMNS,
  decodeFilters,
  decodeSort,
  moveColumn,
  sanitizeColumns,
  toggleColumn,
  type ContactGridView,
  type GridState,
} from "./contactGrid";
import { useContactViewsApi } from "./contactViewsApi";
import { useGridColumnKeys } from "./useGridColumns";

const itemButton =
  "inline-flex size-11 items-center justify-center rounded-md hover:bg-muted md:size-9";

const triggerClass = "min-h-11 md:min-h-9";

/** A toolbar button opening a popover on a computer and a bottom sheet on a phone. */
const ToolbarPanel = ({
  icon,
  label,
  title,
  children,
}: {
  icon: ReactNode;
  label: string;
  title: string;
  /** Receives `closeOnPhone`: closes the sheet on a phone, does nothing in the popover. */
  children: ReactNode | ((closeOnPhone: () => void) => ReactNode);
}) => {
  const translate = useTranslate();
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger
          render={<Button variant="ghost" className={triggerClass} />}
        >
          {icon}
          {label}
        </SheetTrigger>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          className="max-h-[85dvh] overflow-y-auto"
        >
          <SheetHeader>
            <SheetTitle>{title}</SheetTitle>
          </SheetHeader>
          <div className="flex flex-col gap-2 px-4">
            {typeof children === "function"
              ? children(() => setOpen(false))
              : children}
          </div>
          <div className="p-4">
            <SheetClose
              render={<Button variant="outline" className="min-h-11 w-full" />}
            >
              {translate("crm.contact_grid.close")}
            </SheetClose>
          </div>
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" />}>
        {icon}
        {label}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="gap-2 bg-background data-open:animate-none"
      >
        {typeof children === "function" ? children(() => {}) : children}
      </PopoverContent>
    </Popover>
  );
};

const ColumnChooser = () => {
  const translate = useTranslate();
  const [keys, setKeys] = useGridColumnKeys();
  const hidden = GRID_COLUMNS.filter((column) => !keys.includes(column.key));
  const rows = [
    ...keys.flatMap((key) => GRID_COLUMNS.filter((c) => c.key === key)),
    ...hidden,
  ];
  const isMobile = useIsMobile();
  return (
    <ToolbarPanel
      icon={<Columns3 aria-hidden="true" />}
      label={translate(
        isMobile
          ? "crm.contact_grid.fields_button"
          : "crm.contact_grid.columns_button",
      )}
      title={translate(
        isMobile
          ? "crm.contact_grid.fields_label"
          : "crm.contact_grid.columns_label",
      )}
    >
      <ul
        aria-label={translate("crm.contact_grid.columns_label")}
        className="flex flex-col"
      >
        {rows.map((column) => {
          const label = translate(column.labelKey);
          const shown = keys.includes(column.key);
          return (
            <li key={column.key} className="flex min-h-11 items-center gap-2">
              <Checkbox
                aria-label={label}
                checked={shown}
                disabled={column.key === "name"}
                onCheckedChange={() => setKeys(toggleColumn(keys, column.key))}
              />
              <span className="flex-1">{label}</span>
              {shown && (
                <>
                  <button
                    type="button"
                    className={itemButton}
                    aria-label={translate("crm.contact_grid.move_up", {
                      column: label,
                    })}
                    onClick={() => setKeys(moveColumn(keys, column.key, -1))}
                  >
                    <ArrowUp className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={itemButton}
                    aria-label={translate("crm.contact_grid.move_down", {
                      column: label,
                    })}
                    onClick={() => setKeys(moveColumn(keys, column.key, 1))}
                  >
                    <ArrowDown className="size-4" aria-hidden="true" />
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </ToolbarPanel>
  );
};

const VIEWS_QUERY_KEY = ["contacts", "grid-views"];

const SavedViews = () => {
  const translate = useTranslate();
  const notify = useNotify();
  const api = useContactViewsApi();
  const queryClient = useQueryClient();
  const inputId = useId();
  const [name, setName] = useState("");
  const { filterValues, sort, setFilters, setSort, displayedFilters } =
    useListContext();
  const [keys, setKeys] = useGridColumnKeys();

  const { data: views = [] } = useQuery({
    queryKey: VIEWS_QUERY_KEY,
    queryFn: api.list,
    retry: false,
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: VIEWS_QUERY_KEY });
  const onError = () =>
    notify("crm.contact_grid.views_error", { type: "error" });

  const save = useMutation({
    mutationFn: (state: GridState) => api.create(name, state),
    onSuccess: () => {
      setName("");
      return refresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: api.remove,
    onSuccess: refresh,
    onError,
  });

  const recall = (view: ContactGridView) => {
    setFilters(decodeFilters(view.filters), displayedFilters);
    const savedSort = decodeSort(view.sort);
    if (savedSort) setSort(savedSort);
    if (view.columns) setKeys(sanitizeColumns(view.columns));
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "") return;
    save.mutate({ filters: filterValues, sort, columns: keys });
  };

  return (
    <ToolbarPanel
      icon={<Bookmark aria-hidden="true" />}
      label={translate("crm.contact_grid.views_button")}
      title={translate("crm.contact_grid.views_button")}
    >
      {(closeOnPhone) => (
        <>
          {views.length === 0 ? (
            <p className="text-muted-foreground">
              {translate("crm.contact_grid.views_empty")}
            </p>
          ) : (
            <ul
              aria-label={translate("crm.contact_grid.views_label")}
              className="flex flex-col"
            >
              {views.map((view) => (
                <li key={view.id} className="flex min-h-11 items-center gap-1">
                  <button
                    type="button"
                    className="min-h-11 flex-1 rounded-md px-2 text-left hover:bg-muted md:min-h-9"
                    onClick={() => {
                      recall(view);
                      closeOnPhone();
                    }}
                  >
                    {view.name}
                  </button>
                  <button
                    type="button"
                    className={itemButton}
                    aria-label={translate("crm.contact_grid.view_delete", {
                      name: view.name,
                    })}
                    onClick={() => remove.mutate(view.id)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            onSubmit={onSubmit}
            className="flex flex-col gap-2 max-md:order-first"
          >
            <label htmlFor={inputId} className="text-sm font-medium">
              {translate("crm.contact_grid.view_name")}
            </label>
            {/* The container carries the single focus outline, never the field. */}
            <div className="flex min-h-11 items-center rounded-md border md:min-h-10 border-input px-3 outline-0 focus-within:outline-2 focus-within:outline-ring">
              <input
                id={inputId}
                type="text"
                maxLength={120}
                value={name}
                onChange={(event) => setName(event.target.value)}
                onFocus={(event) =>
                  event.currentTarget.scrollIntoView({ block: "center" })
                }
                className="min-h-11 w-full bg-transparent text-base outline-none md:min-h-9 md:text-sm"
              />
            </div>
            <Button
              type="submit"
              className={triggerClass}
              disabled={name.trim() === ""}
            >
              {translate("crm.contact_grid.view_save")}
            </Button>
          </form>
        </>
      )}
    </ToolbarPanel>
  );
};

/** Column chooser and saved views of the contact grid. */
export const ContactGridToolbar = () => (
  <div className="flex flex-row flex-wrap items-center gap-1 md:justify-end">
    <ColumnChooser />
    <SavedViews />
  </div>
);
