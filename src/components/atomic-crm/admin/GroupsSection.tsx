import { X } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

import { useAccountsApi } from "./accountsApi";
import { useServerApi, type GroupView } from "./serverApi";
import { ErrorLine, Section, TextField, SelectField } from "./serverUi";
import { KEYS, useDomains } from "./useServerData";

const GroupRow = ({ group }: { group: GroupView }) => {
  const translate = useTranslate();
  const api = useServerApi();
  const accountsApi = useAccountsApi();
  const queryClient = useQueryClient();
  const accounts = useQuery({
    queryKey: KEYS.accounts,
    queryFn: accountsApi.list,
  });
  const [accountId, setAccountId] = useState("");
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: KEYS.groups });
  const candidates = (accounts.data ?? []).filter(
    (a) => !group.members.some((m) => m.id === a.id),
  );
  const chosen = accountId || candidates[0]?.id || "";
  const add = useMutation({
    mutationFn: () => api.addGroupMember(group.id, chosen),
    onSuccess: () => {
      setAccountId("");
      return refresh();
    },
  });
  const removeMember = useMutation({
    mutationFn: (id: string) => api.removeGroupMember(group.id, id),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteGroup(group.id),
    onSuccess: refresh,
  });
  return (
    <li className="flex flex-col gap-2 border-b py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="font-mono text-[12.5px]">
          {group.emailAddress}
        </strong>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          aria-label={translate("crm.server.groups.delete_named", {
            address: group.emailAddress,
          })}
          onClick={() => remove.mutate()}
        >
          {translate("crm.admin.delete")}
        </Button>
      </div>
      <ErrorLine error={add.error ?? removeMember.error ?? remove.error} />
      {group.members.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          {translate("crm.server.groups.no_members")}
        </p>
      ) : (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {group.members.map((member) => (
            <li key={member.id} className="flex items-center gap-1">
              {member.emailAddress}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={translate("crm.server.groups.remove_member_named", {
                  member: member.emailAddress,
                  address: group.emailAddress,
                })}
                onClick={() => removeMember.mutate(member.id)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {candidates.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <SelectField
            aria-label={translate("crm.server.groups.add_member_named", {
              address: group.emailAddress,
            })}
            value={chosen}
            onChange={(e) => setAccountId(e.target.value)}
          >
            {candidates.map((a) => (
              <option key={a.id} value={a.id}>
                {a.email}
              </option>
            ))}
          </SelectField>
          <Button
            type="button"
            variant="outline"
            disabled={add.isPending || chosen === ""}
            onClick={() => add.mutate()}
          >
            {translate("crm.server.groups.add_member")}
          </Button>
        </div>
      ) : null}
    </li>
  );
};

/** Groups: an address whose members are accounts. */
export const GroupsSection = () => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const domains = useDomains();
  const groups = useQuery({ queryKey: KEYS.groups, queryFn: api.groups });
  const [name, setName] = useState("");
  const [domainId, setDomainId] = useState("");
  const chosenDomain = domainId || domains.data?.[0]?.id || "";
  const create = useMutation({
    mutationFn: () =>
      api.createGroup({ name: name.trim(), domainId: chosenDomain }),
    onSuccess: () => {
      setName("");
      return queryClient.invalidateQueries({ queryKey: KEYS.groups });
    },
  });
  return (
    <Section id="groups-title" title={translate("crm.server.groups.title")}>
      <ErrorLine error={groups.error ?? create.error} />
      {groups.data?.length === 0 ? (
        <EmptyState>{translate("crm.server.groups.empty")}</EmptyState>
      ) : null}
      <ul className="border-t">
        {groups.data?.map((group) => (
          <GroupRow key={group.id} group={group} />
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.server.groups.new")}
          <TextField value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.server.aliases.domain")}
          <SelectField
            value={chosenDomain}
            onChange={(e) => setDomainId(e.target.value)}
          >
            {domains.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SelectField>
        </label>
        <Button
          type="submit"
          disabled={
            create.isPending || name.trim() === "" || chosenDomain === ""
          }
        >
          {translate("crm.server.groups.add")}
        </Button>
      </form>
    </Section>
  );
};
