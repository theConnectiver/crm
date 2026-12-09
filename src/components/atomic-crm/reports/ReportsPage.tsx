import { BarChart3 } from "lucide-react";
import { useLocale, useTranslate } from "ra-core";
import { useEffect, useMemo, useState } from "react";

import { Segmented, SegmentedItem } from "@/components/ui/segmented";

import { useDealStages } from "../deals/useDealPipeline";
import { PageShell } from "../layout/PageShell";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { IconAction } from "../misc/IconAction";
import { RowsSkeleton, ScreenHeader, Tile } from "../settings/Tile";
import { forecastCsv } from "./forecastCsv";
import {
  PERIOD_GROUPS,
  createReportsApi,
  type Forecast,
  type PeriodGroup,
  type ReportsApi,
} from "./reportsApi";

const defaultApi = createReportsApi();

/** The "Prévisions" screen: weighted sales forecast by stage and by period. */
export const ReportsPage = ({ api = defaultApi }: { api?: ReportsApi }) => {
  const translate = useTranslate();
  const locale = useLocale();
  const t = (key: string, args: object = {}) =>
    translate(`crm.reports.${key}`, args);
  const { stages } = useDealStages();
  const [group, setGroup] = useState<PeriodGroup>("month");
  const [forecast, setForecast] = useState<Forecast>();
  const [failure, setFailure] = useState<{ error: unknown }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setForecast(undefined);
    api
      .forecast(group)
      .then((data) => current && (setForecast(data), setFailure(undefined)))
      .catch((error) => current && setFailure({ error }));
    return () => {
      current = false;
    };
  }, [api, group, attempt]);

  const money = useMemo(
    () => new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }),
    [locale],
  );
  const stageLabel = (value: string) =>
    stages.find((s) => s.value === value)?.label ?? value;
  const periodLabel = (value: string) =>
    value === "none" ? t("no_date") : value.replace("-", " ");
  const percent = (p: number) => `${Math.round(p * 100)} %`;

  const exportCsv = () => {
    if (!forecast) return;
    const csv = forecastCsv(forecast, {
      stage: stageLabel,
      period: periodLabel,
      headers: [
        t("col.name"),
        t("col.count"),
        t("col.amount"),
        t("col.probability"),
        t("col.weighted"),
      ],
      total: t("total"),
    });
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `previsions-${group}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const head = (first: string, withProbability: boolean) => (
    <thead>
      <tr className="text-left text-xs text-muted-foreground">
        <th className="py-2 pr-3 font-medium">{first}</th>
        <th className="px-3 font-medium">{t("col.count")}</th>
        <th className="px-3 font-medium">{t("col.amount")}</th>
        {withProbability && (
          <th className="px-3 font-medium">{t("col.probability")}</th>
        )}
        <th className="pl-3 font-medium">{t("col.weighted")}</th>
      </tr>
    </thead>
  );

  return (
    <PageShell className="flex flex-col gap-6 py-4 md:py-6">
      <ScreenHeader
        title={translate("crm.shell.items.reports")}
        subtitle={t("subtitle")}
      />
      <Tile className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Segmented
            aria-label={t("group")}
            className="grow"
            value={group}
            onValueChange={(value) => setGroup(value as PeriodGroup)}
          >
            {PERIOD_GROUPS.map((value) => (
              <SegmentedItem key={value} value={value} className="px-2">
                {t(`groups.${value}`)}
              </SegmentedItem>
            ))}
          </Segmented>
          <IconAction
            action="export"
            variant="outline"
            label={t("export")}
            disabled={!forecast}
            onClick={exportCsv}
          />
        </div>
        {failure ? (
          <ErrorState
            error={failure.error}
            onRetry={() => setAttempt((n) => n + 1)}
          />
        ) : forecast === undefined ? (
          <RowsSkeleton label={translate("crm.errors.loading")} />
        ) : forecast.total.count === 0 ? (
          <EmptyState icon={BarChart3} title={t("empty")} />
        ) : (
          <div className="flex flex-col gap-6 overflow-x-auto">
            <table data-testid="forecast-by-stage" className="w-full text-sm">
              {head(t("by_stage"), true)}
              <tbody>
                {forecast.byStage.map((r) => (
                  <tr key={r.stage} className="border-t border-border/60">
                    <td className="py-2 pr-3">{stageLabel(r.stage)}</td>
                    <td className="px-3">{r.count}</td>
                    <td className="px-3">{money.format(r.amount)}</td>
                    <td className="px-3">{percent(r.probability)}</td>
                    <td className="pl-3 font-medium">
                      {money.format(r.weighted)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table data-testid="forecast-by-period" className="w-full text-sm">
              {head(t("by_period"), false)}
              <tbody>
                {forecast.byPeriod.map((r) => (
                  <tr key={r.period} className="border-t border-border/60">
                    <td className="py-2 pr-3">{periodLabel(r.period)}</td>
                    <td className="px-3">{r.count}</td>
                    <td className="px-3">{money.format(r.amount)}</td>
                    <td className="pl-3 font-medium">
                      {money.format(r.weighted)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t border-border font-medium">
                  <td className="py-2 pr-3">{t("total")}</td>
                  <td className="px-3">{forecast.total.count}</td>
                  <td className="px-3">
                    {money.format(forecast.total.amount)}
                  </td>
                  <td className="pl-3">
                    {money.format(forecast.total.weighted)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Tile>
    </PageShell>
  );
};
ReportsPage.path = "/reports";
