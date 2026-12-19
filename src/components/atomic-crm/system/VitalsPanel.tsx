import { useCallback } from "react";
import { ResizableTable, ResizableTableHead } from "../misc/ResizableTable";
import { CheckCheck, TriangleAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/atomic-crm/misc/EmptyState";
import {
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { VITALS_BUDGETS, type VitalName } from "@/lib/vitals";

import { Failure, Loading, STACKED_TABLE } from "./common";
import { formatNumber, useLoad, useSystemText } from "./hooks";
import { useSystemApi, type VitalsSummary } from "./systemApi";

const NAMES: VitalName[] = ["INP", "LCP", "CLS"];

const display = (name: VitalName, value: number): string => {
  if (name === "CLS") return formatNumber(value);
  if (name === "LCP") return `${formatNumber(Math.round(value / 100) / 10)} s`;
  return `${formatNumber(Math.round(value))} ms`;
};

const overBudget = (row: VitalsSummary, name: VitalName): boolean => {
  const value = row[name.toLowerCase() as "inp" | "lcp" | "cls"];
  return value !== null && value > VITALS_BUDGETS[name];
};

const Value = ({ name, value }: { name: VitalName; value: number | null }) => {
  if (value === null) {
    return <span className="text-muted-foreground">–</span>;
  }
  return <span className="tabular-nums">{display(name, value)}</span>;
};

const State = ({ row }: { row: VitalsSummary }) => {
  const t = useSystemText();
  const over = NAMES.some((name) => overBudget(row, name));
  return over ? (
    <Badge variant="error">
      <TriangleAlert aria-hidden="true" />
      {t("vitals.over", "Over budget")}
    </Badge>
  ) : (
    <Badge variant="ok">
      <CheckCheck aria-hidden="true" />
      {t("vitals.under", "Within budget")}
    </Badge>
  );
};

export const VitalsPanel = () => {
  const t = useSystemText();
  const api = useSystemApi();
  const load = useCallback(() => api.listVitals(), [api]);
  const { data, error, pending } = useLoad(load);

  if (pending) return <Loading />;
  if (!data) return <Failure error={error} />;
  if (data.length === 0) {
    return (
      <EmptyState>
        {t("vitals.empty", "No measurement over the last 7 days.")}
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold tracking-tight">
          {t("vitals.title", "Web Vitals")}
        </h2>
        <p className="text-xs text-muted-foreground">
          {t(
            "vitals.window",
            "75th percentile over the last 7 days, per screen.",
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          {t("vitals.budgets", "Budgets: INP 150 ms, LCP 2.5 s, CLS 0.05.")}
        </p>
      </div>
      <ResizableTable
        storeKey="crm.table.VitalsPanel.1.widths"
        className={STACKED_TABLE}
      >
        <TableHeader>
          <TableRow>
            <ResizableTableHead>
              {t("vitals.screen", "Screen")}
            </ResizableTableHead>
            <ResizableTableHead>
              {t("vitals.samples", "Samples")}
            </ResizableTableHead>
            <ResizableTableHead>INP</ResizableTableHead>
            <ResizableTableHead>LCP</ResizableTableHead>
            <ResizableTableHead>CLS</ResizableTableHead>
            <ResizableTableHead>
              {t("vitals.state", "Budget")}
            </ResizableTableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((row) => (
            <TableRow key={row.screen}>
              <TableCell
                data-label={t("vitals.screen", "Screen")}
                className="font-mono text-xs"
              >
                {row.screen}
              </TableCell>
              <TableCell
                data-label={t("vitals.samples", "Samples")}
                className="tabular-nums"
              >
                {formatNumber(row.samples)}
              </TableCell>
              <TableCell data-label="INP">
                <Value name="INP" value={row.inp} />
              </TableCell>
              <TableCell data-label="LCP">
                <Value name="LCP" value={row.lcp} />
              </TableCell>
              <TableCell data-label="CLS">
                <Value name="CLS" value={row.cls} />
              </TableCell>
              <TableCell data-label={t("vitals.state", "Budget")}>
                <State row={row} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </ResizableTable>
    </div>
  );
};
