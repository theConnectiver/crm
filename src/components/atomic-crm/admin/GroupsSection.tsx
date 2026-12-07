import { UsersRound } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useAccountsApi } from "./accountsApi";
import type { AdminDomain } from "./adminApi";
import { useServerApi, type GroupView } from "./serverApi";
import {
  AdminCreateSheet,
  ChoiceSelect,
  ErrorLine,
  FieldBlock,
  RequiredHint,
  Section,
  TextField,
  ServerEmpty,
} from "./serverUi";
import { KEYS, useDomains } from "./useServerData";
import { ErrorState } from "../misc/ErrorState";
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
          <ChoiceSelect
            className="min-w-0 flex-1 basis-56 sm:max-w-xs"
            label={translate("crm.server.groups.add_member_named", {
              address: group.emailAddress,
            })}
            showLabel={false}
            value={chosen}
            options={candidates.map((a) => ({ value: a.id, label: a.email }))}
            onValueChange={setAccountId}
          />
          <IconAction
            action="add"
            variant="outline"
            label={translate("crm.server.groups.add_member")}
            type="button"
            onClick={() => add.mutate()}
            disabled={add.isPending}
          />
        </div>
      ) : null}
    </li>
  );
};

/** The create-group sheet: the name and the domain of the group address. */
const GroupCreateSheet = ({
  open,
  onOpenChange,
  domains,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  domains: AdminDomain[];
}) => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [domainId, setDomainId] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const chosenDomain = domainId || domains[0]?.id || "";
  const nameMissing = name.trim() === "";
  const domainMissing = chosenDomain === "";
  const reset = () => {
    setName("");
    setDomainId("");
    setSubmitted(false);
  };
  const create = useMutation({
    mutationFn: () =>
      api.createGroup({ name: name.trim(), domainId: chosenDomain }),
    onSuccess: () => {
      reset();
      onOpenChange(false);
      return queryClient.invalidateQueries({ queryKey: KEYS.groups });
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
    if (nameMissing || domainMissing) return;
    create.mutate();
  };

  return (
    <AdminCreateSheet
      open={open}
      onOpenChange={handleOpenChange}
      title={translate("crm.server.groups.sheet_title")}
      error={create.error}
      pending={create.isPending}
      onSubmit={submit}
    >
      <FieldBlock
        label={translate("crm.server.groups.new")}
        hint={<RequiredHint show={submitted && nameMissing} />}
      >
        <TextField
          data-autofocus
          autoComplete="off"
          aria-invalid={submitted && nameMissing}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </FieldBlock>
      <ChoiceSelect
        label={translate("crm.server.aliases.domain")}
        value={chosenDomain}
        options={domains.map((d) => ({ value: d.id, label: d.name }))}
        onValueChange={setDomainId}
        hint={<RequiredHint show={submitted && domainMissing} />}
      />
    </AdminCreateSheet>
  );
};

/** Groups: an address whose members are accounts. The header "+" opens the create sheet. */
export const GroupsSection = () => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const domains = useDomains();
  const groups = useQuery({ queryKey: KEYS.groups, queryFn: api.groups });
  const { undoableDelete, isHidden } = useUndoableDelete();
  const [creating, setCreating] = useState(false);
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
  return (
    <Section
      id="groups-title"
      title={translate("crm.server.groups.title")}
      action={
        <IconAction
          action="add"
          variant="default"
          label={translate("crm.server.groups.add")}
          aria-haspopup="dialog"
          type="button"
          onClick={() => setCreating(true)}
        />
      }
    >
      {groups.error ? (
        <ErrorState
          error={groups.error}
          onRetry={() => void groups.refetch()}
        />
      ) : null}
      {!groups.error && visible?.length === 0 ? (
        <ServerEmpty icon={UsersRound}>
          {translate("crm.server.groups.empty")}
        </ServerEmpty>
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
      <GroupCreateSheet
        open={creating}
        onOpenChange={setCreating}
        domains={domains.data ?? []}
      />
    </Section>
  );
};
