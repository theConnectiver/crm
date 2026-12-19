import {
  createContext,
  useContext,
  useState,
  type ComponentProps,
} from "react";
import { Table, TableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { ColumnResizeHandle } from "./ColumnResizeHandle";
import { useColumnWidths } from "./useColumnWidths";

type Widths = ReturnType<typeof useColumnWidths>;

const ResizableTableContext = createContext<Widths | null>(null);

/**
 * A table whose `ResizableTableHead` cells can be resized by their right edge
 * (mouse, finger, arrow keys; double click restores the automatic width). The
 * widths are kept in the browser store under `storeKey`, one entry per column.
 */
export function ResizableTable({
  storeKey,
  ...props
}: { storeKey: string } & ComponentProps<typeof Table>) {
  const widths = useColumnWidths(storeKey);
  return (
    <ResizableTableContext.Provider value={widths}>
      <Table {...props} />
    </ResizableTableContext.Provider>
  );
}

export function ResizableTableHead({
  className,
  style,
  children,
  ...props
}: ComponentProps<typeof TableHead>) {
  const context = useContext(ResizableTableContext);
  const [cell, setCell] = useState<HTMLTableCellElement | null>(null);
  const id = cell ? String(cell.cellIndex) : null;
  const stored = context && id ? context[0][id] : undefined;
  return (
    <TableHead
      ref={setCell}
      style={stored ? { ...style, width: stored, minWidth: stored } : style}
      className={cn(context && "relative", className)}
      {...props}
    >
      {children}
      {context && cell && id ? (
        <ColumnResizeHandle
          label={cell.textContent?.trim() ?? ""}
          width={stored ?? Math.round(cell.getBoundingClientRect().width)}
          onResize={(width) => context[1](id, width)}
          onAuto={() => context[2](id)}
        />
      ) : null}
    </TableHead>
  );
}
