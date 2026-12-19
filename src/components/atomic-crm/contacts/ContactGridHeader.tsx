import { Draggable, Droppable } from "@hello-pangea/dnd";
import { useListContext, useTranslate } from "ra-core";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { ColumnResizeHandle } from "../misc/ColumnResizeHandle";
import { ActionGlyph } from "../misc/IconAction";
import { ColumnDragContext } from "./ColumnDragContext";
import {
  DEFAULT_COLUMN_WIDTHS,
  GRID_SORT_FIELDS,
  SELECT_COLUMN_WIDTH,
  lockAxis,
  type ContactGridColumn,
  type ContactGridColumnKey,
} from "./contactGrid";
import { useGridColumnKeys } from "./useGridColumns";

const HeaderCell = ({
  column,
  index,
  width,
  order,
  onSort,
  onResize,
}: {
  column: ContactGridColumn;
  index: number;
  width: number;
  /** Direction of the list sort when it is this column's field, else null. */
  order: "ASC" | "DESC" | null;
  onSort: () => void;
  onResize: (width: number) => void;
}) => {
  const translate = useTranslate();
  const label = translate(column.labelKey);
  return (
    <th
      scope="col"
      aria-sort={
        order === "ASC" ? "ascending" : order === "DESC" ? "descending" : "none"
      }
      style={{ width }}
      className="relative p-0 font-medium"
    >
      <Draggable draggableId={`col-${column.key}`} index={index}>
        {(drag, snapshot) => (
          <div
            ref={drag.innerRef}
            {...drag.draggableProps}
            {...drag.dragHandleProps}
            style={lockAxis(drag.draggableProps.style, "x")}
            aria-label={translate("crm.contact_grid.sort_by", {
              column: label,
            })}
            onClick={onSort}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSort();
              }
            }}
            className={cn(
              "flex min-h-11 cursor-grab select-none items-center gap-1 px-3 pr-4 outline-0 transition-colors duration-(--dur-fast) hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
              snapshot.isDragging && "rounded-lg bg-brand-soft shadow-sm",
            )}
          >
            <span className="min-w-0 break-words leading-tight">{label}</span>
            {order ? (
              <ActionGlyph
                action={order === "ASC" ? "moveUp" : "moveDown"}
                className="size-3 shrink-0"
              />
            ) : null}
          </div>
        )}
      </Draggable>
      <ColumnResizeHandle
        label={label}
        width={width}
        onResize={onResize}
        onAuto={() => onResize(DEFAULT_COLUMN_WIDTHS[column.key])}
      />
    </th>
  );
};

/**
 * The header row of the contacts table: each header is dragged to move its
 * column, clicked to sort the list, and resized by its right edge. The draggable
 * is the box inside the cell, so the cell keeps its width while the box moves.
 */
export const ContactGridHeader = ({
  columns,
  widths,
  onResize,
}: {
  columns: ContactGridColumn[];
  widths: Record<ContactGridColumnKey, number>;
  onResize: (key: ContactGridColumnKey, width: number) => void;
}) => {
  const translate = useTranslate();
  const { sort, setSort, data, selectedIds, onSelect, onUnselectItems } =
    useListContext();
  const [, setKeys] = useGridColumnKeys();
  const keys = columns.map((column) => column.key);

  const toggleSort = (key: ContactGridColumnKey) => {
    const field = GRID_SORT_FIELDS[key];
    setSort({
      field,
      order: sort?.field === field && sort.order === "ASC" ? "DESC" : "ASC",
    });
  };

  const rowIds = (data ?? []).map((record) => record.id);
  const allSelected =
    rowIds.length > 0 && rowIds.every((id) => selectedIds.includes(id));

  return (
    <thead>
      <ColumnDragContext keys={keys} onReorder={setKeys} keyboardDrag={false}>
        <Droppable droppableId="contact-grid-columns" direction="horizontal">
          {(droppable) => (
            <tr
              ref={droppable.innerRef}
              {...droppable.droppableProps}
              className="border-b border-border/60 bg-sub text-left text-xs font-medium uppercase tracking-wider text-muted-foreground"
            >
              <th
                scope="col"
                className="p-0"
                style={{ width: SELECT_COLUMN_WIDTH }}
              >
                <div className="flex items-center justify-center">
                  <Checkbox
                    aria-label={translate("crm.contact_records.select_all")}
                    checked={allSelected}
                    onCheckedChange={(checked) =>
                      checked ? onSelect(rowIds) : onUnselectItems()
                    }
                  />
                </div>
              </th>
              {columns.map((column, index) => (
                <HeaderCell
                  key={column.key}
                  column={column}
                  index={index}
                  width={widths[column.key]}
                  order={
                    sort?.field === GRID_SORT_FIELDS[column.key]
                      ? sort.order
                      : null
                  }
                  onSort={() => toggleSort(column.key)}
                  onResize={(width) => onResize(column.key, width)}
                />
              ))}
              {/* The library wants its placeholder inside the droppable; it is kept at zero width. */}
              <th
                aria-hidden="true"
                className="w-0 max-w-0 overflow-hidden p-0"
              >
                {droppable.placeholder}
              </th>
            </tr>
          )}
        </Droppable>
      </ColumnDragContext>
    </thead>
  );
};
