import { useEffect, useState } from "react";
import { ResizableTable, ResizableTableHead } from "./ResizableTable";
import { useSearchParams } from "react-router";
import { AlertCircleIcon } from "lucide-react";
import { Form, useNotify, useTranslate } from "ra-core";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import {
  TableBody,
  TableCaption,
  TableCell,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { FileField, FileInput } from "@/components/admin";
import { ContactImportReview } from "../dataImport/ContactImportReview";
import { useDataImportContext } from "../dataImport/DataImportProvider";
import {
  FileTooLargeError,
  type ImportPreview,
  readPreview,
} from "../dataImport/previewFile";
import type { ImportableResourceName } from "../dataImport/useImportableResources";
import {
  type ImportFromJsonFailures,
  type ImportFromJsonState,
  useImportFromJson,
} from "./useImportFromJson";
import sampleFile from "./import-sample.json?url";
import { IconAction, IconActionLink } from "./IconAction";
import { useCanManageUsers } from "../providers/useCanManageUsers";

type Translate = (key: string, options?: any) => string;

type Selection = { file: File; preview: ImportPreview };

const CSV_ACCEPT = { "text/csv": [".csv"] };
const ACCEPT = { ...CSV_ACCEPT, "application/json": [".json"] };

export const ImportPage = () => {
  const translate = useTranslate();
  const notify = useNotify();
  // A JSON file creates the team through `salesCreate`: CSV only until it exists.
  const canManageUsers = useCanManageUsers();
  const [searchParams] = useSearchParams();
  const { resources, isImporting, startImport } = useDataImportContext();
  const [jsonState, importJson, resetJson] = useImportFromJson();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [mappedFile, setMappedFile] = useState<File | null>(null);
  const [picked, setPicked] = useState<ImportableResourceName | null>(null);

  const requested = searchParams.get("resource");
  const resource =
    resources.find(({ name }) => name === picked) ??
    resources.find(({ name }) => name === requested) ??
    resources[0];

  // The result toast of a JSON import (a CSV import notifies from the provider).
  useEffect(() => {
    if (jsonState.status === "success") {
      const failed = countFailedImports(jsonState.failedImports);
      notify("crm.import.toast.complete", {
        type: failed > 0 ? "warning" : "success",
        messageArgs: {
          imported: Object.values(jsonState.stats).reduce(
            (sum, count) => sum + count,
            0,
          ),
          failed,
        },
      });
    }
    if (jsonState.status === "error") {
      notify("crm.import.error.unable", { type: "error" });
    }
  }, [jsonState, notify]);

  const handleFile = async (file: File | null) => {
    setReadError(null);
    if (!file) {
      setSelection(null);
      return;
    }
    try {
      setSelection({ file, preview: await readPreview(file) });
    } catch (error) {
      setSelection(null);
      setReadError(
        error instanceof FileTooLargeError
          ? "crm.import.error.too_large"
          : "crm.import.error.invalid_file",
      );
    }
  };

  const handleImport = () => {
    if (!selection) return;
    if (selection.preview.kind === "json") {
      importJson(selection.file);
    } else if (resource) {
      startImport(
        resource.name === "contacts" && mappedFile
          ? mappedFile
          : selection.file,
        resource.name,
      );
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl">
      <header className="mb-4 flex flex-col gap-1">
        <h1 className="text-[22px] font-semibold">
          {translate("crm.import.title")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {translate(
            canManageUsers ? "crm.import.subtitle" : "crm.import.subtitle_csv",
          )}
        </p>
      </header>
      {jsonState.status === "importing" ? (
        <ImportFromJsonStatus importState={jsonState} translate={translate} />
      ) : jsonState.status === "success" ? (
        <ImportFromJsonSuccess
          importState={jsonState}
          reset={() => {
            resetJson();
            setSelection(null);
          }}
          translate={translate}
        />
      ) : (
        <div className="flex flex-col gap-4">
          {jsonState.status === "error" && (
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertTitle>{translate("crm.import.error.unable")}</AlertTitle>
              <AlertDescription>
                <p>{jsonState.error.message}</p>
              </AlertDescription>
            </Alert>
          )}
          {readError && (
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertDescription>
                <p>{translate(readError)}</p>
              </AlertDescription>
            </Alert>
          )}
          <p className="text-sm">
            {canManageUsers ? (
              <>
                {translate("crm.import.idle.description_1")}{" "}
                {translate("crm.import.idle.description_2")}{" "}
                <a
                  className="underline max-md:inline-flex max-md:min-h-11 max-md:items-center"
                  download="import-sample.json"
                  href={sampleFile}
                >
                  {translate("crm.import.sample_link")}
                </a>
              </>
            ) : (
              translate("crm.import.idle.description_csv")
            )}
          </p>
          <Form className="flex flex-col gap-4">
            <FileInput
              source="file"
              label="crm.import.file_label"
              accept={canManageUsers ? ACCEPT : CSV_ACCEPT}
              placeholder={
                <p className="text-sm">{translate("crm.import.drop")}</p>
              }
              onChange={handleFile}
            >
              <FileField source="src" title="title" />
            </FileInput>
          </Form>
          {selection && (
            <ImportPreviewSection
              preview={selection.preview}
              resourceName={resource?.name}
              translate={translate}
            />
          )}
          {selection?.preview.kind === "csv" && resources.length > 1 && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="import-resource">
                {translate("crm.import.resource")}
              </Label>
              <Select
                value={resource?.name}
                onValueChange={(name) =>
                  setPicked(name as ImportableResourceName)
                }
                items={resources.map(({ name }) => ({
                  value: name,
                  label: translate(`crm.import.entities.${name}`),
                }))}
              >
                <SelectTrigger
                  id="import-resource"
                  className="w-full max-md:min-h-11"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {resources.map(({ name }) => (
                    <SelectItem key={name} value={name}>
                      {translate(`crm.import.entities.${name}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {selection?.preview.kind === "csv" &&
            resource?.name === "contacts" && (
              <ContactImportReview
                file={selection.file}
                onChange={setMappedFile}
              />
            )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {selection?.preview.kind === "csv" && resource && (
              <IconActionLink
                action="download"
                variant="outline"
                to={`data:text/csv;name=crm_${resource.name}_sample.csv;charset=utf-8,${encodeURIComponent(resource.sampleCsv)}`}
                download={`crm_${resource.name}_sample.csv`}
                label={translate("crm.import.sample_csv_link")}
              />
            )}
            <IconAction
              action="import"
              variant="default"
              type="button"
              label={translate("crm.import.action.import")}
              disabled={!selection || isImporting}
              onClick={handleImport}
            />
          </div>
        </div>
      )}
    </div>
  );
};

ImportPage.path = "/import";

const ImportPreviewSection = ({
  preview,
  resourceName,
  translate,
}: {
  preview: ImportPreview;
  resourceName: ImportableResourceName | undefined;
  translate: Translate;
}) => (
  <section className="flex flex-col gap-2">
    <h2 className="text-base font-semibold">
      {translate("crm.import.preview.title")}
    </h2>
    <p className="text-sm text-muted-foreground">
      {preview.kind === "csv"
        ? translate("crm.import.preview.summary_csv", {
            total: preview.total,
            entity: resourceName
              ? translate(`crm.import.entities.${resourceName}`)
              : "",
          })
        : translate("crm.import.preview.summary_json", {
            details: Object.entries(preview.counts)
              .map(
                ([entity, count]) =>
                  `${translate(`crm.import.entities.${entity}`)} : ${count}`,
              )
              .join(", "),
          })}{" "}
      {translate("crm.import.preview.shown", { shown: preview.rows.length })}
    </p>
    <ResizableTable storeKey="crm.table.ImportPage.1.widths">
      <TableCaption className="sr-only">
        {translate("crm.import.preview.title")}
      </TableCaption>
      <TableHeader>
        <TableRow>
          {preview.columns.map((column) => (
            <ResizableTableHead key={column}>{column}</ResizableTableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {preview.rows.map((row, rowIndex) => (
          <TableRow key={rowIndex}>
            {row.map((cell, cellIndex) => (
              <TableCell key={cellIndex} className="max-w-40 truncate">
                {cell}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </ResizableTable>
  </section>
);

const countFailedImports = (failedImports: ImportFromJsonFailures) =>
  Object.values(failedImports).reduce((sum, list) => sum + list.length, 0);

const ImportFromJsonStatus = ({
  importState,
  translate,
}: {
  importState: ImportFromJsonState;
  translate: (key: string, options?: any) => string;
}) => (
  <>
    <Spinner />
    <p className="my-4 text-sm text-center text-muted-foreground">
      {translate("crm.import.status.in_progress")}
    </p>
    <ImportStats importState={importState} translate={translate} />
  </>
);

const ImportFromJsonSuccess = ({
  importState,
  reset,
  translate,
}: {
  importState: ImportFromJsonState;
  reset: () => void;
  translate: (key: string, options?: any) => string;
}) => (
  <>
    <p className="mb-4 text-sm">
      {translate("crm.import.status.complete")}{" "}
      {hasFailedImports(importState.failedImports) ? (
        <>
          <span className="text-destructive">
            {translate("crm.import.status.some_failed")}{" "}
          </span>
          <DownloadErrorFileButton
            failedImports={importState.failedImports}
            translate={translate}
          />
        </>
      ) : (
        <span>{translate("crm.import.status.all_success")}</span>
      )}
    </p>
    <ImportStats importState={importState} translate={translate} />
    <div className="flex justify-end mt-4">
      <IconAction
        action="import"
        variant="outline"
        label={translate("crm.import.action.import_another")}
        onClick={reset}
      />
    </div>
  </>
);

const hasFailedImports = (failedImports: ImportFromJsonFailures) => {
  return (
    failedImports.sales.length > 0 ||
    failedImports.companies.length > 0 ||
    failedImports.contacts.length > 0 ||
    failedImports.notes.length > 0 ||
    failedImports.tasks.length > 0
  );
};

const DownloadErrorFileButton = ({
  failedImports,
  translate,
}: {
  failedImports: ImportFromJsonFailures;
  translate: (key: string, options?: any) => string;
}) => {
  return (
    <IconActionLink
      action="download"
      variant="outline"
      label={translate("crm.import.action.download_error_report")}
      onClick={async (event) => {
        const json = JSON.stringify(failedImports);
        const blob = new Blob([json], { type: "octet/stream" });
        const url = window.URL.createObjectURL(blob);
        event.currentTarget.href = url;
      }}
      download="atomic-crm-import-report.json"
    />
  );
};

const ImportStats = ({
  importState: { stats, failedImports },
  translate,
}: {
  importState: ImportFromJsonState;
  translate: (key: string, options?: any) => string;
}) => {
  const data = [
    {
      entity: "sales",
      imported: stats.sales,
      failed: failedImports.sales.length,
    },
    {
      entity: "companies",
      imported: stats.companies,
      failed: failedImports.companies.length,
    },
    {
      entity: "contacts",
      imported: stats.contacts,
      failed: failedImports.contacts.length,
    },
    {
      entity: "notes",
      imported: stats.notes,
      failed: failedImports.notes.length,
    },
    {
      entity: "tasks",
      imported: stats.tasks,
      failed: failedImports.tasks.length,
    },
  ];
  return (
    <ResizableTable storeKey="crm.table.ImportPage.2.widths">
      <TableCaption className="sr-only">
        {translate("crm.import.status.table_caption")}
      </TableCaption>
      <TableHeader>
        <TableRow>
          <ResizableTableHead className="w-25"></ResizableTableHead>
          <ResizableTableHead className="text-right">
            {translate("crm.import.status.imported")}
          </ResizableTableHead>
          <ResizableTableHead className="text-right">
            {translate("crm.import.status.failed")}
          </ResizableTableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.map((record) => (
          <TableRow key={record.entity}>
            <TableCell className="font-medium">
              {translate(`crm.import.entities.${record.entity}`)}
            </TableCell>
            <TableCell className="text-right text-success">
              {record.imported}
            </TableCell>
            <TableCell
              className={cn(
                "text-right",
                record.failed > 0 && "text-destructive",
              )}
            >
              {record.failed}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </ResizableTable>
  );
};
