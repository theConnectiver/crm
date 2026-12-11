import { useEffect, useMemo, useState } from "react";
import { useGetList, useTranslate } from "ra-core";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import {
  CONTACT_IMPORT_FIELDS,
  applyMapping,
  autoMap,
  buildImportFile,
  findDuplicates,
  parseCsvRows,
  type ColumnMapping,
  type ContactImportField,
  type CsvRow,
  type RowDecision,
} from "../contacts/importMapping";

const NONE = "__none__";
// The server rejects pages above 1000 rows, so a larger request loads nothing.
const EXISTING_PAGE_SIZE = 1000;

/**
 * Mapping step then duplicate review of a contact CSV. Hands the import page
 * the CSV to import (mapped columns, rows the owner skipped removed).
 */
export const ContactImportReview = ({
  file,
  onChange,
}: {
  file: File;
  onChange: (file: File | null) => void;
}) => {
  const translate = useTranslate();
  const [parsed, setParsed] = useState<{
    headers: string[];
    rows: CsvRow[];
  } | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [decisions, setDecisions] = useState<Record<number, RowDecision>>({});
  const { data: existing, total } = useGetList("contacts", {
    pagination: { page: 1, perPage: EXISTING_PAGE_SIZE },
    // Newest first: when more contacts exist than one page holds, the recent ones are still checked.
    sort: { field: "id", order: "DESC" },
  });

  useEffect(() => {
    let cancelled = false;
    file.text().then((text) => {
      if (cancelled) return;
      const result = parseCsvRows(text);
      setParsed(result);
      setMapping(autoMap(result.headers));
      setDecisions({});
    });
    return () => {
      cancelled = true;
    };
  }, [file]);

  const mapped = useMemo(
    () => (parsed && mapping ? applyMapping(parsed.rows, mapping) : []),
    [parsed, mapping],
  );
  const duplicates = useMemo(
    () => findDuplicates(mapped, existing ?? []),
    [mapped, existing],
  );

  // Flagged rows default to "skip": nothing is created or merged unless the owner says so.
  const decisionOf = (index: number): RowDecision => decisions[index] ?? "skip";

  useEffect(() => {
    if (!mapping) return;
    const effective = Object.fromEntries(
      duplicates.map(({ index }) => [index, decisions[index] ?? "skip"]),
    );
    onChange(buildImportFile(mapped, effective, file.name));
  }, [mapped, duplicates, decisions, mapping, file.name, onChange]);

  if (!parsed || !mapping) return null;

  const columnOptions = [
    { value: NONE, label: translate("crm.import.mapping.none") },
    ...parsed.headers.map((header) => ({ value: header, label: header })),
  ];

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">
          {translate("crm.import.mapping.title")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {translate("crm.import.mapping.help")}
        </p>
        {CONTACT_IMPORT_FIELDS.map((field: ContactImportField) => (
          <div
            key={field}
            className="flex flex-col gap-1 md:flex-row md:items-center md:gap-3"
          >
            <Label htmlFor={`map-${field}`} className="md:w-48">
              {translate(`crm.import.mapping.fields.${field}`)}
            </Label>
            <Select
              value={mapping[field] || NONE}
              onValueChange={(value) =>
                setMapping((current) =>
                  current
                    ? {
                        ...current,
                        [field]: value === NONE ? "" : (value ?? ""),
                      }
                    : current,
                )
              }
              items={columnOptions}
            >
              <SelectTrigger
                id={`map-${field}`}
                className="w-full max-md:min-h-11 md:flex-1"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {columnOptions.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ))}
      </section>
      {existing && total != null && total > existing.length && (
        <p role="alert" className="text-sm text-destructive">
          {translate("crm.import.duplicates.truncated", {
            loaded: existing.length,
            total,
          })}
        </p>
      )}
      {duplicates.length > 0 && (
        <section
          className="flex flex-col gap-2"
          aria-label={translate("crm.import.duplicates.title")}
        >
          <h2 className="text-base font-semibold">
            {translate("crm.import.duplicates.title")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {translate("crm.import.duplicates.help", {
              count: duplicates.length,
            })}
          </p>
          {duplicates.map(({ index, reason, against }) => {
            const row = mapped[index];
            const label =
              `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim();
            return (
              <div
                key={index}
                className="flex flex-col gap-1 rounded-md border p-3 md:flex-row md:items-center md:justify-between"
              >
                <div className="text-sm">
                  <p className="font-medium">
                    {label || row.email_work || `#${index + 1}`}
                  </p>
                  <p className="text-muted-foreground">
                    {translate(`crm.import.duplicates.reason_${reason}`, {
                      where: translate(
                        `crm.import.duplicates.against_${against}`,
                      ),
                    })}
                  </p>
                </div>
                <Select
                  value={decisionOf(index)}
                  onValueChange={(value) =>
                    setDecisions({
                      ...decisions,
                      [index]: value as RowDecision,
                    })
                  }
                  items={[
                    {
                      value: "skip",
                      label: translate("crm.import.duplicates.skip"),
                    },
                    {
                      value: "create",
                      label: translate("crm.import.duplicates.create"),
                    },
                  ]}
                >
                  <SelectTrigger
                    aria-label={translate("crm.import.duplicates.choice", {
                      name: label,
                    })}
                    className="w-full max-md:min-h-11 md:w-56"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="skip">
                      {translate("crm.import.duplicates.skip")}
                    </SelectItem>
                    <SelectItem value="create">
                      {translate("crm.import.duplicates.create")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
};
