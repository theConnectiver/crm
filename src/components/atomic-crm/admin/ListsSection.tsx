import { X } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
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

const ListRow = ({ list }: { list: ListView }) => {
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
  const remove = useMutation({
    mutationFn: () => api.deleteList(list.id),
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
        <Button
          type="button"
          variant="destructive"
          size="sm"
          aria-label={translate("crm.server.lists.delete_named", {
            address: list.emailAddress,
          })}
          onClick={() => remove.mutate()}
        >
          {translate("crm.admin.delete")}
        </Button>
      </div>
      <ErrorLine error={add.error ?? removeMember.error ?? remove.error} />
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {list.recipients.map((member) => (
          <li key={member} className="flex items-center gap-1">
            {member}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={translate("crm.server.lists.remove_member_named", {
                member,
                address: list.emailAddress,
              })}
              onClick={() => removeMember.mutate(member)}
            >
              <X />
            </Button>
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
        <Button
          type="submit"
          variant="outline"
          disabled={add.isPending || address.trim() === ""}
        >
          {translate("crm.server.lists.add_member")}
        </Button>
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
      {lists.data?.length === 0 ? (
        <EmptyState>{translate("crm.server.lists.empty")}</EmptyState>
      ) : null}
      <ul className="border-t">
        {lists.data?.map((list) => (
          <ListRow key={list.id} list={list} />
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
        <Button
          type="submit"
          className="sm:mt-6"
          disabled={
            create.isPending || name.trim() === "" || chosenDomain === ""
          }
        >
          {translate("crm.server.lists.add")}
        </Button>
      </form>
    </Section>
  );
};
