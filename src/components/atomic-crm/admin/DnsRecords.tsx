import { useTranslate } from "ra-core";

import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { KIND_LABEL, stateOf, type RecordState } from "./dnsRecordState";
import type { DnsCheck, DnsRecord } from "./serverApi";
import { CopyButton } from "./serverUi";

const BADGE = {
  ok: "ok",
  unknown: "outline",
  missing: "error",
  different: "warning",
  error: "warning",
} as const;

const StateBadge = ({ state }: { state: RecordState }) => {
  const translate = useTranslate();
  const text: Record<RecordState, string> = {
    ok: translate("crm.server.dns.status_ok"),
    missing: translate("crm.server.dns.status_missing"),
    different: translate("crm.server.dns.status_different"),
    error: translate("crm.server.dns.status_error"),
    unknown: translate("crm.server.dns.status_unknown"),
  };
  return <Badge variant={BADGE[state]}>{text[state]}</Badge>;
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
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{translate("crm.server.dns.kind")}</TableHead>
          <TableHead>{translate("crm.server.dns.name")}</TableHead>
          <TableHead>{translate("crm.server.dns.value")}</TableHead>
          <TableHead>{translate("crm.server.dns.state")}</TableHead>
          <TableHead>
            <span className="sr-only">
              {translate("crm.server.dns.actions")}
            </span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {records.map((record) => {
          const { state, found } = stateOf(record, check);
          return (
            <TableRow
              key={`${record.kind}|${record.name}|${record.type}|${record.value}`}
            >
              <TableCell className="align-top">
                <strong>{KIND_LABEL[record.kind]}</strong>
                <br />
                <span className="text-xs text-muted-foreground">
                  {record.type}
                </span>
              </TableCell>
              <TableCell className="align-top font-mono text-[12.5px]">
                {record.name}
              </TableCell>
              <TableCell className="min-w-[220px] align-top font-mono text-[12.5px] whitespace-normal break-all">
                {record.value}
                {found.length > 0 ? (
                  <span className="mt-1 block font-sans text-xs text-muted-foreground">
                    {translate("crm.server.dns.found", {
                      value: found.join(" | "),
                    })}
                  </span>
                ) : null}
              </TableCell>
              <TableCell className="align-top">
                <StateBadge state={state} />
              </TableCell>
              <TableCell className="align-top">
                <CopyButton
                  value={record.value}
                  label={translate("crm.server.dns.copy_named", {
                    kind: `${KIND_LABEL[record.kind]} ${record.name}`,
                  })}
                />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
};
