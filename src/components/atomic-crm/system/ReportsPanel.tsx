import { useCallback, useState } from "react";

import { ResizableTable, ResizableTableHead } from "../misc/ResizableTable";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "../misc/EmptyState";
import {
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { Failure, Loading, STACKED_TABLE, SubTabs } from "./common";
import { formatDay, useLoad, useServerWord, useSystemText } from "./hooks";
import {
  useSystemApi,
  type ReportDetail,
  type ReportDirection,
  type ReportFamily,
  type ReportSummary,
} from "./systemApi";

const period = (r: ReportSummary) =>
  `${formatDay(r.dateRangeStart)} – ${formatDay(r.dateRangeEnd)}`;

const Verdict = ({ report }: { report: ReportSummary }) => {
  const t = useSystemText();
  return report.failed === 0 ? (
    <Badge variant="ok">{t("reports.ok", "Compliant")}</Badge>
  ) : (
    <Badge variant="warning">
      {t("reports.failures", "%{count} failed", { count: report.failed })}
    </Badge>
  );
};

const Result = ({ value }: { value: string }) => {
  const word = useServerWord();
  return (
    <Badge variant={value === "pass" ? "ok" : "error"}>
      {word("result", value)}
    </Badge>
  );
};

const Detail = ({ report }: { report: ReportDetail }) => {
  const t = useSystemText();
  const word = useServerWord();
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h3 className="text-base font-semibold">
        {report.organization ?? report.reportId}
        {report.domain ? ` · ${report.domain}` : ""}
      </h3>
      {report.family === "dmarc" ? (
        <ResizableTable
          storeKey="crm.table.ReportsPanel.1.widths"
          className={STACKED_TABLE}
        >
          <TableHeader>
            <TableRow>
              <ResizableTableHead>
                {t("reports.source", "Source address")}
              </ResizableTableHead>
              <ResizableTableHead>
                {t("reports.messages", "Messages")}
              </ResizableTableHead>
              <ResizableTableHead>SPF</ResizableTableHead>
              <ResizableTableHead>DKIM</ResizableTableHead>
              <ResizableTableHead>
                {t("reports.decision", "Decision")}
              </ResizableTableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.records.map((r, i) => (
              <TableRow key={`${r.sourceIp}-${i}`}>
                <TableCell
                  data-label={t("reports.source", "Source address")}
                  className="font-mono text-[12.5px]"
                >
                  {r.sourceIp ?? "—"}
                </TableCell>
                <TableCell data-label={t("reports.messages", "Messages")}>
                  {r.count}
                </TableCell>
                <TableCell data-label={"SPF"}>
                  <Result value={r.spf} />
                </TableCell>
                <TableCell data-label={"DKIM"}>
                  <Result value={r.dkim} />
                </TableCell>
                <TableCell data-label={t("reports.decision", "Decision")}>
                  {word("disposition", r.disposition)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </ResizableTable>
      ) : (
        <ResizableTable
          storeKey="crm.table.ReportsPanel.2.widths"
          className={STACKED_TABLE}
        >
          <TableHeader>
            <TableRow>
              <ResizableTableHead>
                {t("reports.policy", "Policy")}
              </ResizableTableHead>
              <ResizableTableHead>
                {t("reports.mx", "Servers")}
              </ResizableTableHead>
              <ResizableTableHead>
                {t("reports.successful", "Successful sessions")}
              </ResizableTableHead>
              <ResizableTableHead>
                {t("reports.failed", "Failed sessions")}
              </ResizableTableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.policies.map((p, i) => (
              <TableRow key={`${p.domain}-${i}`}>
                <TableCell data-label={t("reports.policy", "Policy")}>
                  {p.domain} · {p.type}
                </TableCell>
                <TableCell
                  data-label={t("reports.mx", "Servers")}
                  className="font-mono text-[12.5px]"
                >
                  {p.mxHosts.join(", ") || "—"}
                </TableCell>
                <TableCell
                  data-label={t("reports.successful", "Successful sessions")}
                >
                  {p.successful}
                </TableCell>
                <TableCell data-label={t("reports.failed", "Failed sessions")}>
                  {p.failed}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </ResizableTable>
      )}
      <p className="text-xs text-muted-foreground">
        {t("reports.period", "Period: %{period}.", { period: period(report) })}
      </p>
    </div>
  );
};

const Selected = ({
  family,
  direction,
  id,
}: {
  family: ReportFamily;
  direction: ReportDirection;
  id: string;
}) => {
  const api = useSystemApi();
  const load = useCallback(
    () => api.getReport(family, direction, id),
    [api, family, direction, id],
  );
  const { data, error, pending } = useLoad(load);
  return pending ? (
    <Loading />
  ) : data ? (
    <Detail report={data} />
  ) : (
    <Failure error={error} />
  );
};

const Reports = ({
  family,
  direction,
}: {
  family: ReportFamily;
  direction: ReportDirection;
}) => {
  const t = useSystemText();
  const api = useSystemApi();
  const [picked, setPicked] = useState<string>();
  const load = useCallback(
    () => api.listReports(family, direction),
    [api, family, direction],
  );
  const { data, error, pending } = useLoad(load);
  if (pending) return <Loading />;
  if (!data) return <Failure error={error} />;
  if (data.items.length === 0) {
    return <EmptyState title={t("reports.empty", "No report.")} />;
  }
  const current = data.items.find((r) => r.id === picked) ?? data.items[0]!;
  return (
    <div className="flex flex-wrap items-start gap-x-7 gap-y-5">
      <ul className="flex min-w-[min(260px,100%)] flex-[0_1_300px] flex-col border-t border-border">
        {data.items.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              aria-pressed={r.id === current.id}
              onClick={() => setPicked(r.id)}
              className={`flex min-h-14 w-full items-center gap-2 border-b border-border px-2.5 py-2 text-left text-sm outline-0 hover:bg-sub focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${r.id === current.id ? "bg-act" : ""}`}
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <strong className="truncate">
                  {r.organization ?? r.reportId}
                </strong>
                <span className="text-xs text-muted-foreground">
                  {r.domain ?? "—"} · {period(r)}
                </span>
              </span>
              <Verdict report={r} />
            </button>
          </li>
        ))}
      </ul>
      <div className="min-w-0 flex-[1_1_480px]">
        <Selected family={family} direction={direction} id={current.id} />
      </div>
    </div>
  );
};

export const ReportsPanel = () => {
  const t = useSystemText();
  const [family, setFamily] = useState<ReportFamily>("dmarc");
  const [direction, setDirection] = useState<ReportDirection>("received");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-x-8">
        <SubTabs
          label={t("reports.kind", "Report type")}
          value={family}
          onChange={setFamily}
          options={[
            { value: "dmarc", label: "DMARC" },
            { value: "tls", label: "TLS-RPT" },
          ]}
        />
        <SubTabs
          label={t("reports.direction", "Direction")}
          value={direction}
          onChange={setDirection}
          options={[
            { value: "received", label: t("reports.received", "Received") },
            { value: "outgoing", label: t("reports.outgoing", "To send") },
          ]}
        />
      </div>
      <Reports
        key={`${family}/${direction}`}
        family={family}
        direction={direction}
      />
    </div>
  );
};
