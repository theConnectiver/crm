import { RefreshCw } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { DkimPanel } from "./DkimPanel";
import { DnsRecords } from "./DnsRecords";
import { KIND_LABEL } from "./dnsRecordState";
import { asDomainTab, DOMAIN_TABS, type DomainTab } from "./domainTabs";
import { useAdminApi, type AdminDomain } from "./adminApi";
import { useServerApi, type DnsKind } from "./serverApi";
import { formatDateTime } from "./serverFormat";
import { ErrorLine, Section, TextField } from "./serverUi";

/** Description, enable and delete of one domain: the AD1 actions, one click each. */
const DomainActions = ({
  domain,
  onDeleted,
}: {
  domain: AdminDomain;
  onDeleted: () => void;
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
  // No confirmation step: the server audits the deletion with a snapshot first.
  const remove = useMutation({
    mutationFn: () => api.deleteDomain(domain.id),
    onSuccess: () => {
      onDeleted();
      return refresh();
    },
  });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={editing}
          aria-label={translate("crm.admin.edit_named", { name: domain.name })}
          onClick={() => setEditing((v) => !v)}
        >
          {translate("crm.admin.edit")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={translate("crm.admin.delete_named", {
            name: domain.name,
          })}
          onClick={() => remove.mutate()}
        >
          {translate("crm.admin.delete")}
        </Button>
      </div>
      <ErrorLine error={update.error ?? remove.error} />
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
          <Button type="submit" disabled={update.isPending}>
            {translate("crm.admin.save")}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => update.mutate({ enabled: !domain.enabled })}
          >
            {domain.enabled
              ? translate("crm.admin.domains.disable")
              : translate("crm.admin.domains.enable")}
          </Button>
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
  onDeleted,
}: {
  domain: AdminDomain;
  tab: DomainTab;
  onTab: (tab: DomainTab) => void;
  onDeleted: () => void;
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
    <div className="flex min-w-0 flex-1 basis-[560px] flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold break-all">{domain.name}</h2>
          <p className="text-sm text-muted-foreground">
            {domain.description ?? ""}
            {domain.enabled
              ? ""
              : ` ${translate("crm.admin.domains.disabled")}`}
          </p>
          <p className="text-xs text-muted-foreground">
            {check.data
              ? translate("crm.server.dns.last_check", {
                  date: formatDateTime(check.data.checkedAt),
                })
              : translate("crm.server.dns.never_checked")}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={run.isPending}
          onClick={() => run.mutate()}
        >
          <RefreshCw />
          {run.isPending
            ? translate("crm.server.dns.checking")
            : translate("crm.server.dns.check")}
        </Button>
      </div>
      <ErrorLine error={dns.error ?? run.error} />
      <DomainActions domain={domain} onDeleted={onDeleted} />

      <Tabs
        value={tab}
        onValueChange={(value) => onTab(asDomainTab(String(value)))}
      >
        <TabsList
          aria-label={translate("crm.server.dns.sections", {
            domain: domain.name,
          })}
          className="w-full justify-start overflow-x-auto"
        >
          {DOMAIN_TABS.map((value) => (
            <TabsTrigger key={value} value={value} className="flex-none">
              {tabLabel(value)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview" className="flex flex-col gap-6 pt-4">
          {main.length === 0 ? (
            <EmptyState>
              {translate("crm.server.dns.empty", { kind: "DNS" })}
            </EmptyState>
          ) : (
            <DnsRecords records={main} check={check.data} />
          )}
          {server.length > 0 ? (
            <Section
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
              <EmptyState>
                {translate("crm.server.dns.empty", { kind: KIND_LABEL[value] })}
              </EmptyState>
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
