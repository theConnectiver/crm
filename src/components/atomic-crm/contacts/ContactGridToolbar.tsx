import { useListContext, useNotify, useTranslate } from "ra-core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Columns3, Bookmark, Trash2 } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  "inline-flex size-9 items-center justify-center rounded-md hover:bg-muted";

const ColumnChooser = () => {
  const translate = useTranslate();
  const [keys, setKeys] = useGridColumnKeys();
  const hidden = GRID_COLUMNS.filter((column) => !keys.includes(column.key));
  const rows = [
    ...keys.flatMap((key) => GRID_COLUMNS.filter((c) => c.key === key)),
    ...hidden,
  ];
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" />}>
        <Columns3 aria-hidden="true" />
        {translate("crm.contact_grid.columns_button")}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="gap-1 bg-background data-open:animate-none"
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
                  onCheckedChange={() =>
                    setKeys(toggleColumn(keys, column.key))
                  }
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
      </PopoverContent>
    </Popover>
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
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" />}>
        <Bookmark aria-hidden="true" />
        {translate("crm.contact_grid.views_button")}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="gap-2 bg-background data-open:animate-none"
      >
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
                  className="min-h-9 flex-1 rounded-md px-2 text-left hover:bg-muted"
                  onClick={() => recall(view)}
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
        <form onSubmit={onSubmit} className="flex flex-col gap-2">
          <label htmlFor={inputId} className="text-sm font-medium">
            {translate("crm.contact_grid.view_name")}
          </label>
          {/* The container carries the single focus outline, never the field. */}
          <div className="flex min-h-10 items-center rounded-md border border-input px-3 outline-0 focus-within:outline-2 focus-within:outline-ring">
            <input
              id={inputId}
              type="text"
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="min-h-9 w-full bg-transparent text-sm outline-none"
            />
          </div>
          <Button type="submit" disabled={name.trim() === ""}>
            {translate("crm.contact_grid.view_save")}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
};

/** Column chooser and saved views of the contact grid. */
export const ContactGridToolbar = () => (
  <div className="flex flex-row flex-wrap items-center justify-end gap-1">
    <ColumnChooser />
    <SavedViews />
  </div>
);
