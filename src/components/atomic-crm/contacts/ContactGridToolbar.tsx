import { ConfirmDeleteAction } from "../misc/ConfirmDeleteAction";
import {
  Draggable,
  Droppable,
  type DraggableChildrenFn,
  type DraggableProvided,
} from "@hello-pangea/dnd";
import { createPortal } from "react-dom";
import { useListContext, useNotify, useTranslate } from "ra-core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { ActionGlyph, IconAction } from "../misc/IconAction";
import type { ActionKey } from "../misc/actionIcons";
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

import { ColumnDragContext } from "./ColumnDragContext";
import {
  GRID_COLUMNS,
  decodeFilters,
  decodeSort,
  lockAxis,
  sanitizeColumns,
  toggleColumn,
  type ContactGridColumn,
  type ContactGridColumnKey,
  type ContactGridView,
  type GridState,
} from "./contactGrid";
import { useContactViewsApi } from "./contactViewsApi";
import { DensityToggle } from "@/components/admin/density-toggle";
import { GRID_STORE_KEY } from "./contactGrid";
import { useGridColumnKeys } from "./useGridColumns";

/** A toolbar button opening a popover on a computer and a bottom sheet on a phone. */
const ToolbarPanel = ({
  action,
  label,
  title,
  children,
}: {
  action: ActionKey;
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
        <SheetTrigger render={<IconAction action={action} label={label} />} />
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
              render={
                <IconAction
                  action="composerClose"
                  variant="outline"
                  label={translate("crm.contact_grid.close")}
                />
              }
            />
          </div>
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Popover>
      <PopoverTrigger render={<IconAction action={action} label={label} />} />
      <PopoverContent
        align="end"
        className="gap-2 bg-background data-open:animate-none"
      >
        {typeof children === "function" ? children(() => {}) : children}
      </PopoverContent>
    </Popover>
  );
};

/** One shown column of the chooser: a check box and a grip row that is dragged to move the column. */
const ChooserRow = ({
  column,
  provided,
  isDragging,
  onToggle,
}: {
  column: ContactGridColumn;
  provided: DraggableProvided;
  isDragging: boolean;
  onToggle: (key: ContactGridColumnKey) => void;
}) => {
  const translate = useTranslate();
  const label = translate(column.labelKey);
  return (
    <li
      ref={provided.innerRef}
      {...provided.draggableProps}
      style={lockAxis(provided.draggableProps.style, "y")}
      className={cn(
        "flex min-h-11 items-center gap-2",
        isDragging && "bg-muted",
      )}
    >
      <Checkbox
        aria-label={label}
        checked
        disabled={column.key === "name"}
        onCheckedChange={() => onToggle(column.key)}
      />
      <span
        {...provided.dragHandleProps}
        aria-label={translate("crm.contact_grid.move", { column: label })}
        className="flex min-h-11 flex-1 cursor-grab select-none items-center gap-2"
      >
        <ActionGlyph
          action="dragHandle"
          className="size-4 shrink-0 text-muted-foreground"
        />
        {label}
      </span>
    </li>
  );
};

const ColumnChooser = () => {
  const translate = useTranslate();
  const [keys, setKeys] = useGridColumnKeys();
  const visible = keys.flatMap((key) =>
    GRID_COLUMNS.filter((column) => column.key === key),
  );
  const hidden = GRID_COLUMNS.filter((column) => !keys.includes(column.key));
  const isMobile = useIsMobile();
  const toggle = (key: ContactGridColumnKey) =>
    setKeys(toggleColumn(keys, key));
  const renderChooserClone: DraggableChildrenFn = (
    provided,
    snapshot,
    rubric,
  ) =>
    createPortal(
      <ChooserRow
        column={visible[rubric.source.index]}
        provided={provided}
        isDragging={snapshot.isDragging}
        onToggle={toggle}
      />,
      document.body,
    );
  return (
    <ToolbarPanel
      action="columns"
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
      <ColumnDragContext keys={keys} onReorder={setKeys}>
        {/* The desktop popover is positioned with a transform, which offsets a fixed dragged row, so there it is drawn in the page body. On the phone sheet that clone made touchmove stop (observed in Chromium), so the row is dragged in place. */}
        <Droppable
          droppableId="contact-grid-chooser"
          renderClone={isMobile ? undefined : renderChooserClone}
        >
          {(droppable) => (
            <ul
              ref={droppable.innerRef}
              {...droppable.droppableProps}
              aria-label={translate("crm.contact_grid.columns_label")}
              className="flex flex-col"
            >
              {visible.map((column, index) => (
                <Draggable
                  key={column.key}
                  draggableId={`choose-${column.key}`}
                  index={index}
                >
                  {(drag, snapshot) => (
                    <ChooserRow
                      column={column}
                      provided={drag}
                      isDragging={snapshot.isDragging}
                      onToggle={toggle}
                    />
                  )}
                </Draggable>
              ))}
              {droppable.placeholder}
            </ul>
          )}
        </Droppable>
      </ColumnDragContext>
      {hidden.length > 0 && (
        <ul className="flex flex-col">
          {hidden.map((column) => {
            const label = translate(column.labelKey);
            return (
              <li key={column.key} className="flex min-h-11 items-center gap-2">
                <Checkbox
                  aria-label={label}
                  checked={false}
                  onCheckedChange={() => toggle(column.key)}
                />
                <span className="flex-1">{label}</span>
              </li>
            );
          })}
        </ul>
      )}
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
      action="saveQuery"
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
                    className="min-h-11 flex-1 rounded-lg px-2 text-left transition-colors hover:bg-brand-soft md:min-h-9"
                    onClick={() => {
                      recall(view);
                      closeOnPhone();
                    }}
                  >
                    {view.name}
                  </button>
                  <ConfirmDeleteAction
                    tone="danger"
                    label={translate("crm.contact_grid.view_delete", {
                      name: view.name,
                    })}
                    onConfirm={() => remove.mutate(view.id)}
                  />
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
            <div className="flex min-h-11 items-center rounded-xl border md:min-h-10 border-input shadow-xs px-3 outline-0 focus-within:outline-2 focus-within:outline-ring">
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
            <IconAction
              type="submit"
              action="save"
              variant="outline"
              label={translate("crm.contact_grid.view_save")}
              disabled={name.trim() === ""}
            />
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
    <DensityToggle storeKey={GRID_STORE_KEY} />
    <SavedViews />
  </div>
);
