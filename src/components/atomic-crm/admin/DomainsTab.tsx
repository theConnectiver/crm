import { useTranslate } from "ra-core";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";

import { DomainDetail } from "./DomainDetail";
import type { DomainTab } from "./domainTabs";
import { useAdminApi, type AdminDomain } from "./adminApi";
import type { DnsCheck } from "./serverApi";
import { useServerApi } from "./serverApi";
import {
  AdminCreateSheet,
  FieldBlock,
  RequiredHint,
  TextField,
} from "./serverUi";
import { KEYS } from "./useServerData";
import { ErrorState } from "../misc/ErrorState";
import { IconAction } from "../misc/IconAction";
import { UNDO_DELAY_LONG_MS, useUndoableDelete } from "../misc/undoableDelete";

/** What the last DNS check said about a domain, in one badge (none before a check). */
const DomainBadge = ({ domain }: { domain: AdminDomain }) => {
  const translate = useTranslate();
  const api = useServerApi();
  const { data } = useQuery<DnsCheck>({
    queryKey: ["admin", "dns-check", domain.id],
    queryFn: () => api.checkDns(domain.id),
    enabled: false,
  });
  if (!data) {
    return (
      <Badge variant="outline">
        {translate("crm.server.dns.summary_unknown")}
      </Badge>
    );
  }
  const bad = data.results.filter((r) => r.status !== "ok").length;
  return bad === 0 ? (
    <Badge variant="ok">{translate("crm.server.dns.summary_ok")}</Badge>
  ) : (
    <Badge variant="warning">
      {translate("crm.server.dns.summary_issues", { smart_count: bad })}
    </Badge>
  );
};

/** The create-domain sheet: name and optional description. Closing it clears the fields. */
const DomainCreateSheet = ({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void;
}) => {
  const translate = useTranslate();
  const api = useAdminApi();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const nameMissing = name.trim() === "";
  const reset = () => {
    setName("");
    setDescription("");
    setSubmitted(false);
  };
  const create = useMutation({
    mutationFn: () =>
      api.createDomain({
        name: name.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
      }),
    onSuccess: (domain) => {
      reset();
      onOpenChange(false);
      onCreated(domain.id);
      return queryClient.invalidateQueries({ queryKey: KEYS.domains });
    },
  });
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      reset();
      create.reset();
    }
    onOpenChange(next);
  };
  const submit = () => {
    setSubmitted(true);
    if (nameMissing) return;
    create.mutate();
  };

  return (
    <AdminCreateSheet
      open={open}
      onOpenChange={handleOpenChange}
      title={translate("crm.admin.domains.sheet_title")}
      error={create.error}
      pending={create.isPending}
      onSubmit={submit}
    >
      <FieldBlock
        label={translate("crm.admin.domains.name")}
        hint={<RequiredHint show={submitted && nameMissing} />}
      >
        <TextField
          data-autofocus
          autoComplete="off"
          placeholder="exemple.fr"
          aria-invalid={submitted && nameMissing}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </FieldBlock>
      <FieldBlock label={translate("crm.admin.domains.description")}>
        <TextField
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </FieldBlock>
    </AdminCreateSheet>
  );
};

/** Domains of the mail server: the list on the left, the selected domain on the right. */
export const DomainsTab = ({
  selected,
  tab,
  onSelect,
  onTab,
}: {
  selected: string | null;
  tab: DomainTab;
  onSelect: (id: string | null) => void;
  onTab: (tab: DomainTab) => void;
}) => {
  const translate = useTranslate();
  const api = useAdminApi();
  const queryClient = useQueryClient();
  const domains = useQuery({
    queryKey: KEYS.domains,
    queryFn: api.listDomains,
  });
  const [creating, setCreating] = useState(false);
  const { undoableDelete, isHidden } = useUndoableDelete();
  const list = (domains.data ?? []).filter((d) => !isHidden(d.id));
  const current = list.find((d) => d.id === selected) ?? list[0];
  // The domain goes at once (the detail moves to the next one); the DELETE is
  // sent when the "Annuler" toast expires. The server audits the deletion with
  // a snapshot first.
  const removeDomain = (domain: AdminDomain) =>
    undoableDelete({
      id: domain.id,
      message: translate("crm.admin.domains.deleted", { name: domain.name }),
      delayMs: UNDO_DELAY_LONG_MS,
      run: async () => {
        await api.deleteDomain(domain.id);
        await queryClient.invalidateQueries({ queryKey: KEYS.domains });
      },
    });

  return (
    <div className="flex flex-wrap items-start gap-x-8 gap-y-6">
      <div className="flex min-w-0 flex-1 basis-[240px] flex-col sm:max-w-[320px]">
        <div className="flex items-center justify-between gap-2 pb-2">
          <h2 className="text-base font-semibold">
            {translate("crm.admin.domains.title")}
          </h2>
          <IconAction
            action="add"
            variant="default"
            label={translate("crm.admin.domains.add")}
            aria-haspopup="dialog"
            type="button"
            onClick={() => setCreating(true)}
          />
        </div>
        {domains.error ? (
          <ErrorState
            error={domains.error}
            onRetry={() => void domains.refetch()}
          />
        ) : null}
        {domains.data && list.length === 0 ? (
          <EmptyState>{translate("crm.admin.domains.empty")}</EmptyState>
        ) : null}
        <ul className="border-t">
          {list.map((domain) => (
            <li key={domain.id} className="border-b">
              <button
                type="button"
                aria-pressed={domain.id === current?.id}
                onClick={() => onSelect(domain.id)}
                className="flex min-h-11 w-full items-center justify-between gap-2 px-2 text-left text-sm outline-none hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:font-semibold aria-pressed:bg-muted"
              >
                <span className="min-w-0 break-all">{domain.name}</span>
                <DomainBadge domain={domain} />
              </button>
            </li>
          ))}
        </ul>
        <DomainCreateSheet
          open={creating}
          onOpenChange={setCreating}
          onCreated={onSelect}
        />
      </div>
      {current ? (
        <DomainDetail
          key={current.id}
          domain={current}
          tab={tab}
          onTab={onTab}
          onDelete={() => removeDomain(current)}
        />
      ) : domains.data || domains.error ? null : (
        <p className="text-sm text-muted-foreground">
          {translate("crm.server.dns.pick")}
        </p>
      )}
    </div>
  );
};
