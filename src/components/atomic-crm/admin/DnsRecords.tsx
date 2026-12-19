import { useTranslate } from "ra-core";

import { ResizableTable, ResizableTableHead } from "../misc/ResizableTable";
import { Badge } from "@/components/ui/badge";
import {
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

import { KIND_LABEL, stateOf, type RecordState } from "./dnsRecordState";
import type { DnsCheck, DnsRecord } from "./serverApi";
import { CopyButton, STACKED_TABLE } from "./serverUi";

const ROW_TONE: Record<RecordState, string> = {
  ok: "",
  unknown: "",
  missing: "bg-error/5",
  different: "bg-warning/5",
  error: "bg-warning/5",
};

const LABEL_TONE: Record<RecordState, string> = {
  ok: "sr-only",
  unknown: "sr-only",
  missing: "mt-1 block font-sans text-xs font-medium text-error",
  different: "mt-1 block font-sans text-xs font-medium text-warning",
  error: "mt-1 block font-sans text-xs font-medium text-warning",
};

/**
 * The one verification status of a domain: "Valid" or "N to fix".
 * Shown once, in the domain header; the rows below only highlight what fails.
 */
export const DnsSummaryBadge = ({ check }: { check: DnsCheck }) => {
  const translate = useTranslate();
  const bad = check.results.filter((r) => r.status !== "ok").length;
  return bad === 0 ? (
    <Badge variant="ok" data-status="summary">
      {translate("crm.server.dns.summary_ok")}
    </Badge>
  ) : (
    <Badge variant="warning" data-status="summary">
      {translate("crm.server.dns.summary_issues", { smart_count: bad })}
    </Badge>
  );
};

/** Records to publish with what the last DNS check found. The check is never run on its own. */
export const DnsRecords = ({
  records,
  check,
}: {
  records: DnsRecord[];
  check: DnsCheck | undefined;
}) => {
  const translate = useTranslate();
  const stateText: Record<RecordState, string> = {
    ok: translate("crm.server.dns.status_ok"),
    missing: translate("crm.server.dns.status_missing"),
    different: translate("crm.server.dns.status_different"),
    error: translate("crm.server.dns.status_error"),
    unknown: translate("crm.server.dns.status_unknown"),
  };
  return (
    <ResizableTable
      storeKey="crm.table.DnsRecords.1.widths"
      className={STACKED_TABLE}
    >
      <TableHeader>
        <TableRow>
          <ResizableTableHead>
            {translate("crm.server.dns.kind")}
          </ResizableTableHead>
          <ResizableTableHead>
            {translate("crm.server.dns.name")}
          </ResizableTableHead>
          <ResizableTableHead>
            {translate("crm.server.dns.value")}
          </ResizableTableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {records.map((record) => {
          const { state, found } = stateOf(record, check);
          return (
            <TableRow
              key={`${record.kind}|${record.name}|${record.type}|${record.value}`}
              data-record-state={state}
              className={cn(ROW_TONE[state])}
            >
              <TableCell className="align-top">
                <strong>{KIND_LABEL[record.kind]}</strong>
                <br />
                <span className="text-xs text-muted-foreground">
                  {record.type}
                </span>
              </TableCell>
              <TableCell
                className="align-top font-mono text-[12.5px]"
                data-label={translate("crm.server.dns.name")}
              >
                {record.name}
              </TableCell>
              <TableCell
                className="min-w-[220px] align-top whitespace-normal"
                data-label={translate("crm.server.dns.value")}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 font-mono text-[12.5px] break-all">
                    {record.value}
                  </span>
                  <CopyButton
                    value={record.value}
                    label={translate("crm.server.dns.copy_named", {
                      kind: `${KIND_LABEL[record.kind]} ${record.name}`,
                    })}
                  />
                </div>
                {found.length > 0 ? (
                  <span className="mt-1 block font-sans text-xs text-muted-foreground">
                    {translate("crm.server.dns.found", {
                      value: found.join(" | "),
                    })}
                  </span>
                ) : null}
                <span className={LABEL_TONE[state]}>{stateText[state]}</span>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </ResizableTable>
  );
};
