import { useTranslate } from "ra-core";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { EmptyState } from "@/components/ui/empty-state";

import { useServerApi, type ListView } from "./serverApi";
import {
  ErrorLine,
  Section,
  TextField,
  TextAreaField,
  SelectField,
} from "./serverUi";
import { KEYS, useDomains } from "./useServerData";
import { IconAction } from "../misc/IconAction";
import { useUndoableDelete } from "../misc/undoableDelete";

const ListRow = ({
  list,
  onDelete,
}: {
  list: ListView;
  onDelete: () => void;
}) => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const [address, setAddress] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEYS.lists });
  const add = useMutation({
    mutationFn: () => api.addRecipient(list.id, address.trim()),
    onSuccess: () => {
      setAddress("");
      return refresh();
    },
  });
  const removeMember = useMutation({
    mutationFn: (member: string) => api.removeRecipient(list.id, member),
    onSuccess: refresh,
  });
  return (
    <li className="flex flex-col gap-2 border-b py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <strong className="font-mono text-[12.5px]">
            {list.emailAddress}
          </strong>
          <p className="text-xs text-muted-foreground">
            {translate("crm.server.lists.members_count", {
              smart_count: list.recipients.length,
            })}
          </p>
        </div>
        <IconAction
          action="trash"
          variant="outline"
          tone="danger"
          label={translate("crm.server.lists.delete_named", {
            address: list.emailAddress,
          })}
          type="button"
          onClick={onDelete}
        />
      </div>
      <ErrorLine error={add.error ?? removeMember.error} />
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {list.recipients.map((member) => (
          <li key={member} className="flex items-center gap-1">
            {member}
            <IconAction
              action="remove"
              label={translate("crm.server.lists.remove_member_named", {
                member,
                address: list.emailAddress,
              })}
              type="button"
              onClick={() => removeMember.mutate(member)}
            />
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          add.mutate();
        }}
      >
        <TextField
          className="max-w-[280px]"
          aria-label={translate("crm.server.lists.add_member_named", {
            address: list.emailAddress,
          })}
          placeholder={translate("crm.server.lists.member")}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
        <IconAction
          action="add"
          variant="outline"
          label={translate("crm.server.lists.add_member")}
          type="submit"
          disabled={add.isPending || address.trim() === ""}
        />
      </form>
    </li>
  );
};

/** Mailing lists: an address that delivers to a set of email addresses. */
export const ListsSection = () => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const domains = useDomains();
  const lists = useQuery({ queryKey: KEYS.lists, queryFn: api.lists });
  const { undoableDelete, isHidden } = useUndoableDelete();
  const visible = lists.data?.filter((l) => !isHidden(l.id));
  // The row goes at once; the DELETE is sent when the "Annuler" toast expires.
  const removeList = (list: ListView) =>
    undoableDelete({
      id: list.id,
      message: translate("crm.server.lists.deleted", {
        address: list.emailAddress,
      }),
      run: async () => {
        await api.deleteList(list.id);
        await queryClient.invalidateQueries({ queryKey: KEYS.lists });
      },
    });
  const [name, setName] = useState("");
  const [domainId, setDomainId] = useState("");
  const [members, setMembers] = useState("");
  const chosenDomain = domainId || domains.data?.[0]?.id || "";
  const create = useMutation({
    mutationFn: () => {
      const recipients = members
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      return api.createList({
        name: name.trim(),
        domainId: chosenDomain,
        ...(recipients.length > 0 ? { recipients } : {}),
      });
    },
    onSuccess: () => {
      setName("");
      setMembers("");
      return queryClient.invalidateQueries({ queryKey: KEYS.lists });
    },
  });
  return (
    <Section id="lists-title" title={translate("crm.server.lists.title")}>
      <ErrorLine error={lists.error ?? create.error} />
      {visible?.length === 0 ? (
        <EmptyState>{translate("crm.server.lists.empty")}</EmptyState>
      ) : null}
      <ul className="border-t">
        {visible?.map((list) => (
          <ListRow
            key={list.id}
            list={list}
            onDelete={() => removeList(list)}
          />
        ))}
      </ul>
      <form
        className="flex flex-wrap items-start gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.server.lists.new")}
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
        <label className="flex min-w-[240px] flex-1 flex-col gap-1 text-sm">
          {translate("crm.server.lists.members")}
          <TextAreaField
            rows={3}
            value={members}
            onChange={(e) => setMembers(e.target.value)}
          />
        </label>
        <IconAction
          action="add"
          variant="default"
          label={translate("crm.server.lists.add")}
          type="submit"
          disabled={
            create.isPending || name.trim() === "" || chosenDomain === ""
          }
        />
      </form>
    </Section>
  );
};
