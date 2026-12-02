import { useCallback } from "react";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { Failure, Loading, Section, STACKED_TABLE } from "./common";
import { formatDay, useLoad, useSystemText } from "./hooks";
import { useSystemApi, type Certificate } from "./systemApi";

const variants = {
  valid: "ok",
  expiring: "warning",
  expired: "error",
  "not-yet-valid": "outline",
} as const;

const StatusBadge = ({ status }: { status: Certificate["status"] }) => {
  const t = useSystemText();
  const labels = {
    valid: t("certs.valid", "Valid"),
    expiring: t("certs.expiring", "Expires soon"),
    expired: t("certs.expired", "Expired"),
    "not-yet-valid": t("certs.not_yet", "Not yet valid"),
  };
  return <Badge variant={variants[status]}>{labels[status]}</Badge>;
};

export const CertificatesPanel = () => {
  const t = useSystemText();
  const api = useSystemApi();
  const load = useCallback(() => api.listCertificates(), [api]);
  const { data, error, pending } = useLoad(load);
  if (pending) return <Loading />;
  if (!data) return <Failure error={error} />;
  return (
    <div className="flex flex-col gap-6">
      {data.certificates.length === 0 ? (
        <EmptyState>{t("certs.empty", "No certificate.")}</EmptyState>
      ) : (
        <Table className={STACKED_TABLE}>
          <TableHeader>
            <TableRow>
              <TableHead>{t("certs.names", "Host names")}</TableHead>
              <TableHead>{t("certs.issuer", "Issuer")}</TableHead>
              <TableHead>{t("certs.expiry", "Expires")}</TableHead>
              <TableHead>{t("certs.state", "State")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.certificates.map((c) => (
              <TableRow key={c.id}>
                <TableCell
                  data-label={t("certs.names", "Host names")}
                  className="whitespace-normal break-all font-mono text-[12.5px]"
                >
                  {c.names.join(", ") || "—"}
                </TableCell>
                <TableCell data-label={t("certs.issuer", "Issuer")}>
                  {c.issuer}
                </TableCell>
                <TableCell data-label={t("certs.expiry", "Expires")}>
                  {formatDay(c.notValidAfter)}
                  <span className="block text-xs text-muted-foreground">
                    {c.daysLeft >= 0
                      ? t(
                          "certs.days_left",
                          "%{smart_count} jour restant |||| %{smart_count} jours restants",
                          { smart_count: c.daysLeft },
                        )
                      : t(
                          "certs.days_ago",
                          "expiré depuis %{smart_count} jour |||| expiré depuis %{smart_count} jours",
                          { smart_count: -c.daysLeft },
                        )}
                  </span>
                </TableCell>
                <TableCell data-label={t("certs.state", "State")}>
                  <StatusBadge status={c.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {data.acmeProviders.length > 0 && (
        <Section title={t("certs.acme", "Automatic renewal (ACME)")}>
          <ul>
            {data.acmeProviders.map((p) => (
              <li key={p.id} className="border-b border-border py-2 text-sm">
                <strong>{p.description || p.directory}</strong>
                <span className="block text-xs text-muted-foreground">
                  {t(
                    "certs.acme_detail",
                    "Renews %{before} before expiry, challenge %{challenge}",
                    { before: p.renewBefore, challenge: p.challengeType },
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
};
