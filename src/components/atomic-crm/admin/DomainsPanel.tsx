import { useState } from "react";
import { useTranslate } from "ra-core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { useAdminApi, type AdminDomain } from "./adminApi";
import { DkimPanel } from "./DkimPanel";

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const DomainRow = ({ domain }: { domain: AdminDomain }) => {
  const translate = useTranslate();
  const api = useAdminApi();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [showDkim, setShowDkim] = useState(false);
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
    onSuccess: refresh,
  });
  const error = update.error ?? remove.error;

  return (
    <li className="flex flex-col py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium">{domain.name}</div>
          {editing ? null : (
            <div className="text-sm text-muted-foreground">
              {domain.description ?? ""}
              {domain.enabled
                ? ""
                : ` ${translate("crm.admin.domains.disabled")}`}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={showDkim}
            aria-label={translate("crm.admin.dkim.toggle_named", {
              domain: domain.name,
            })}
            onClick={() => setShowDkim((v) => !v)}
          >
            DKIM
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={translate("crm.admin.edit_named", {
              name: domain.name,
            })}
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
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {messageOf(error)}
        </p>
      ) : null}
      {editing ? (
        <form
          className="flex flex-wrap items-end gap-2 pt-2"
          onSubmit={(event) => {
            event.preventDefault();
            update.mutate({ description: description.trim() || null });
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {translate("crm.admin.domains.description")}
            <Input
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
      {showDkim ? <DkimPanel domain={domain} /> : null}
    </li>
  );
};

/** Domains of the mail server: list, create, edit, delete (AD1). */
export const DomainsPanel = () => {
  const translate = useTranslate();
  const api = useAdminApi();
  const queryClient = useQueryClient();
  const domains = useQuery({
    queryKey: ["admin", "domains"],
    queryFn: api.listDomains,
  });
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const create = useMutation({
    mutationFn: () =>
      api.createDomain({
        name: name.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
      }),
    onSuccess: () => {
      setName("");
      setDescription("");
      return queryClient.invalidateQueries({ queryKey: ["admin", "domains"] });
    },
  });
  const error = domains.error ?? create.error;

  return (
    <section aria-labelledby="admin-domains" className="flex flex-col gap-2">
      <h2 id="admin-domains" className="text-lg font-semibold">
        {translate("crm.admin.domains.title")}
      </h2>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {messageOf(error)}
        </p>
      ) : null}
      {domains.data?.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {translate("crm.admin.domains.empty")}
        </p>
      ) : null}
      <ul className="flex flex-col divide-y">
        {domains.data?.map((domain) => (
          <DomainRow key={domain.id} domain={domain} />
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2 pt-2"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.admin.domains.name")}
          <Input
            value={name}
            placeholder="exemple.fr"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.admin.domains.description")}
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <Button type="submit" disabled={create.isPending || name.trim() === ""}>
          {translate("crm.admin.domains.add")}
        </Button>
      </form>
    </section>
  );
};
