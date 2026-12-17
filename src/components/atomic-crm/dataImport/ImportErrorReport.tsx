import { downloadCSV, useTranslate } from "ra-core";
import { DownloadIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ImportRowError } from "./types";

type Translate = (key: string, options?: any) => string;

const reasonOf = (error: ImportRowError, translate: Translate) => {
  const reason = translate(`crm.data_import.reason.${error.code}`, {
    _: error.code,
  });
  return error.message ? `${reason} (${error.message})` : reason;
};

// A cell starting with these is read as a formula by spreadsheet software.
const csvCell = (value: string | number | undefined) => {
  const text = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

export const ImportErrorReport = ({
  open,
  onClose,
  importCount,
  errorCount,
  errors,
}: {
  open: boolean;
  onClose(): void;
  importCount: number;
  errorCount: number;
  errors: ImportRowError[];
}) => {
  const translate = useTranslate();
  const overflow = errorCount - errors.length;

  const download = () => {
    const header = ["row", "column", "value", "reason"]
      .map((column) =>
        csvCell(translate(`crm.data_import.report.column_${column}`)),
      )
      .join(",");
    const lines = errors.map((error) =>
      [error.row || "", error.column, error.value, reasonOf(error, translate)]
        .map(csvCell)
        .join(","),
    );
    downloadCSV([header, ...lines].join("\n"), "import_errors");
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{translate("crm.data_import.report.title")}</DialogTitle>
          <DialogDescription>
            {translate("crm.data_import.report.summary", {
              importCount,
              errorCount,
            })}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-80 overflow-y-auto text-sm">
          {errors.map((error, index) => (
            <li key={index} className="border-b py-1.5 last:border-0">
              <span className="font-medium">
                {error.row
                  ? translate("crm.data_import.report.row", { row: error.row })
                  : translate("crm.data_import.report.file")}
              </span>
              {error.column && (
                <span className="text-muted-foreground">
                  {" · "}
                  {error.column}
                  {error.value ? ` = "${error.value}"` : ""}
                </span>
              )}
              {" — "}
              {reasonOf(error, translate)}
            </li>
          ))}
        </ul>
        {overflow > 0 && (
          <p className="text-muted-foreground text-sm">
            {translate("crm.data_import.report.more", { count: overflow })}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={download}>
            <DownloadIcon />
            {translate("crm.data_import.report.download")}
          </Button>
          <Button onClick={onClose}>
            {translate("crm.data_import.report.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
