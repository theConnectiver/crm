import { Globe } from "lucide-react";
import { EmptyState } from "../misc/EmptyState";
import { useTranslate } from "ra-core";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { DkimPanel } from "./DkimPanel";
import { DnsRecords, DnsSummaryBadge } from "./DnsRecords";
import { KIND_LABEL } from "./dnsRecordState";
import { asDomainTab, DOMAIN_TABS, type DomainTab } from "./domainTabs";
import { useAdminApi, type AdminDomain } from "./adminApi";
import { useServerApi, type DnsKind } from "./serverApi";
import { formatDateTime } from "./serverFormat";
import { cn } from "@/lib/utils";
import { ErrorLine, Section, TextField, WRAPPING_TABS, TILE } from "./serverUi";
import { IconAction } from "../misc/IconAction";

/** Description, enable and delete of one domain: the AD1 actions, one click each. */
const DomainActions = ({
  domain,
  onDelete,
}: {
  domain: AdminDomain;
  onDelete: () => void;
}) => {
  const translate = useTranslate();
  const api = useAdminApi();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [description, setDescription] = useState(domain.description ?? "");
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["admin", "domains"] });
  const update = useMutation({
    mutationFn: (patch: { description?: string | null; enabled?: boolean }) =>
      api.updateDomain(domain.id, patch),
    onSuccess: () => {
      setEditing(false);
      return refresh();
    },
  });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1">
        <IconAction
          action="edit"
          label={translate("crm.admin.edit_named", { name: domain.name })}
          type="button"
          onClick={() => setEditing((v) => !v)}
          aria-expanded={editing}
        />
        <IconAction
          action="trash"
          tone="danger"
          label={translate("crm.admin.delete_named", {
            name: domain.name,
          })}
          type="button"
          onClick={onDelete}
        />
      </div>
      <ErrorLine error={update.error} />
      {editing ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            update.mutate({ description: description.trim() || null });
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {translate("crm.admin.domains.description")}
            <TextField
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <IconAction
            action="save"
            variant="default"
            label={translate("crm.admin.save")}
            type="submit"
            disabled={update.isPending}
          />
          <IconAction
            action={domain.enabled ? "disable" : "enable"}
            variant="outline"
            label={
              domain.enabled
                ? translate("crm.admin.domains.disable")
                : translate("crm.admin.domains.enable")
            }
            type="button"
            onClick={() => update.mutate({ enabled: !domain.enabled })}
          />
        </form>
      ) : null}
    </div>
  );
};

/**
 * One domain: its DNS records by purpose, as the server computes them, and the
 * DNS check. "Vérifier le DNS" asks the public DNS (`dns/check`); nothing is
 * checked until it is pressed.
 */
export const DomainDetail = ({
  domain,
  tab,
  onTab,
  onDelete,
}: {
  domain: AdminDomain;
  tab: DomainTab;
  onTab: (tab: DomainTab) => void;
  onDelete: () => void;
}) => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const dns = useQuery({
    queryKey: ["admin", "dns", domain.id],
    queryFn: () => api.dns(domain.id),
  });
  const check = useQuery({
    queryKey: ["admin", "dns-check", domain.id],
    queryFn: () => api.checkDns(domain.id),
    enabled: false,
  });
  const run = useMutation({
    mutationFn: () => api.checkDns(domain.id),
    onSuccess: (result) =>
      queryClient.setQueryData(["admin", "dns-check", domain.id], result),
  });
  const records = dns.data?.records ?? [];
  const ofKind = (kind: DnsKind) => records.filter((r) => r.kind === kind);
  const main = records.filter((r) => r.kind !== "other");
  const server = ofKind("other");
  const tabLabel = (value: DomainTab) =>
    value === "overview"
      ? translate("crm.server.dns.tab_overview")
      : KIND_LABEL[value];

  return (
    <div
      className={cn(
        TILE,
        "flex min-w-0 flex-1 basis-[560px] flex-col gap-4 p-5",
      )}
    >
      <div
        data-slot="domain-header"
        className="flex flex-wrap items-start justify-between gap-3"
      >
        <div className="min-w-0">
          <h2 className="text-base font-semibold break-all">{domain.name}</h2>
          <p className="text-sm text-muted-foreground">
            {domain.description ?? ""}
            {domain.enabled
              ? ""
              : ` ${translate("crm.admin.domains.disabled")}`}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {check.data ? (
              <>
                <DnsSummaryBadge check={check.data} />
                <span>
                  {translate("crm.server.dns.last_check", {
                    date: formatDateTime(check.data.checkedAt),
                  })}
                </span>
              </>
            ) : (
              <span>{translate("crm.server.dns.never_checked")}</span>
            )}
          </div>
        </div>
        <IconAction
          action="checkDns"
          variant="outline"
          label={
            run.isPending
              ? translate("crm.server.dns.checking")
              : translate("crm.server.dns.check")
          }
          type="button"
          onClick={() => run.mutate()}
          disabled={run.isPending}
        />
      </div>
      <ErrorLine error={dns.error ?? run.error} />
      <DomainActions domain={domain} onDelete={onDelete} />

      <Tabs
        value={tab}
        onValueChange={(value) => onTab(asDomainTab(String(value)))}
      >
        <TabsList
          aria-label={translate("crm.server.dns.sections", {
            domain: domain.name,
          })}
          className={WRAPPING_TABS}
        >
          {DOMAIN_TABS.map((value) => (
            <TabsTrigger key={value} value={value} className="flex-none">
              {tabLabel(value)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview" className="flex flex-col gap-6 pt-4">
          {main.length === 0 ? (
            <EmptyState
              icon={Globe}
              title={translate("crm.server.dns.empty", { kind: "DNS" })}
            />
          ) : (
            <DnsRecords records={main} check={check.data} />
          )}
          {server.length > 0 ? (
            <Section
              flat
              id={`server-records-${domain.id}`}
              title={translate("crm.server.dns.server_title")}
              note={translate("crm.server.dns.server_note")}
            >
              <DnsRecords records={server} check={check.data} />
            </Section>
          ) : null}
        </TabsContent>
        {DOMAIN_TABS.filter((v) => v !== "overview").map((value) => (
          <TabsContent
            key={value}
            value={value}
            className="flex flex-col gap-6 pt-4"
          >
            {ofKind(value as DnsKind).length === 0 ? (
              <EmptyState
                icon={Globe}
                title={translate("crm.server.dns.empty", {
                  kind: KIND_LABEL[value],
                })}
              />
            ) : (
              <DnsRecords
                records={ofKind(value as DnsKind)}
                check={check.data}
              />
            )}
            {value === "dkim" ? <DkimPanel domain={domain} /> : null}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
};
