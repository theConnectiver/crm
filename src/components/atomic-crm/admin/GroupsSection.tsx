import { useTranslate } from "ra-core";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { EmptyState } from "@/components/ui/empty-state";

import { useAccountsApi } from "./accountsApi";
import { useServerApi, type GroupView } from "./serverApi";
import { ErrorLine, Section, TextField, SelectField } from "./serverUi";
import { KEYS, useDomains } from "./useServerData";
import { IconAction } from "../misc/IconAction";
import { useUndoableDelete } from "../misc/undoableDelete";

const GroupRow = ({
  group,
  onDelete,
}: {
  group: GroupView;
  onDelete: () => void;
}) => {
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
  return (
    <li className="flex flex-col gap-2 border-b py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="font-mono text-[12.5px]">
          {group.emailAddress}
        </strong>
        <IconAction
          action="trash"
          variant="outline"
          tone="danger"
          label={translate("crm.server.groups.delete_named", {
            address: group.emailAddress,
          })}
          type="button"
          onClick={onDelete}
        />
      </div>
      <ErrorLine error={add.error ?? removeMember.error} />
      {group.members.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          {translate("crm.server.groups.no_members")}
        </p>
      ) : (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {group.members.map((member) => (
            <li key={member.id} className="flex items-center gap-1">
              {member.emailAddress}
              <IconAction
                action="remove"
                label={translate("crm.server.groups.remove_member_named", {
                  member: member.emailAddress,
                  address: group.emailAddress,
                })}
                type="button"
                onClick={() => removeMember.mutate(member.id)}
              />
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
          <IconAction
            action="add"
            variant="outline"
            label={translate("crm.server.groups.add_member")}
            type="button"
            onClick={() => add.mutate()}
            disabled={add.isPending || chosen === ""}
          />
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
  const { undoableDelete, isHidden } = useUndoableDelete();
  const visible = groups.data?.filter((g) => !isHidden(g.id));
  // The row goes at once; the DELETE is sent when the "Annuler" toast expires.
  const removeGroup = (group: GroupView) =>
    undoableDelete({
      id: group.id,
      message: translate("crm.server.groups.deleted", {
        address: group.emailAddress,
      }),
      run: async () => {
        await api.deleteGroup(group.id);
        await queryClient.invalidateQueries({ queryKey: KEYS.groups });
      },
    });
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
      {visible?.length === 0 ? (
        <EmptyState>{translate("crm.server.groups.empty")}</EmptyState>
      ) : null}
      <ul className="border-t">
        {visible?.map((group) => (
          <GroupRow
            key={group.id}
            group={group}
            onDelete={() => removeGroup(group)}
          />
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
        <IconAction
          action="add"
          variant="default"
          label={translate("crm.server.groups.add")}
          type="submit"
          disabled={
            create.isPending || name.trim() === "" || chosenDomain === ""
          }
        />
      </form>
    </Section>
  );
};
