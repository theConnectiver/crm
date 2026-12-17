import { ClipboardList } from "lucide-react";
import { EmptyState } from "../misc/EmptyState";
import { useTranslate } from "ra-core";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AdminDomain } from "./adminApi";
import { useServerApi, type ListView } from "./serverApi";
import {
  AdminCreateSheet,
  ChoiceSelect,
  ErrorLine,
  FieldBlock,
  RequiredHint,
  Section,
  TextField,
  TextAreaField,
} from "./serverUi";
import { KEYS, useDomains } from "./useServerData";
import { ErrorState } from "../misc/ErrorState";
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
  const [missing, setMissing] = useState(false);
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
  const submitMember = (event: FormEvent) => {
    event.preventDefault();
    if (address.trim() === "") {
      setMissing(true);
      return;
    }
    setMissing(false);
    add.mutate();
  };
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
        noValidate
        className="flex flex-wrap items-center gap-2"
        onSubmit={submitMember}
      >
        <TextField
          className="max-w-[280px]"
          aria-label={translate("crm.server.lists.add_member_named", {
            address: list.emailAddress,
          })}
          aria-invalid={missing}
          placeholder={translate("crm.server.lists.member")}
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            setMissing(false);
          }}
        />
        <IconAction
          action="add"
          variant="outline"
          label={translate("crm.server.lists.add_member")}
          type="submit"
          disabled={add.isPending}
        />
        {missing ? (
          <div className="basis-full">
            <RequiredHint show />
          </div>
        ) : null}
      </form>
    </li>
  );
};

/** The create-list sheet: the name, the domain and the members, one address per line. */
const ListCreateSheet = ({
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
  const [members, setMembers] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const chosenDomain = domainId || domains[0]?.id || "";
  const nameMissing = name.trim() === "";
  const domainMissing = chosenDomain === "";
  const reset = () => {
    setName("");
    setDomainId("");
    setMembers("");
    setSubmitted(false);
  };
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
      reset();
      onOpenChange(false);
      return queryClient.invalidateQueries({ queryKey: KEYS.lists });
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
      title={translate("crm.server.lists.sheet_title")}
      error={create.error}
      pending={create.isPending}
      onSubmit={submit}
    >
      <FieldBlock
        label={translate("crm.server.lists.new")}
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
      <FieldBlock label={translate("crm.server.lists.members")}>
        <TextAreaField
          rows={4}
          value={members}
          onChange={(e) => setMembers(e.target.value)}
        />
      </FieldBlock>
    </AdminCreateSheet>
  );
};

/** Mailing lists: an address that delivers to a set of email addresses. The header "+" opens the create sheet. */
export const ListsSection = () => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const domains = useDomains();
  const lists = useQuery({ queryKey: KEYS.lists, queryFn: api.lists });
  const { undoableDelete, isHidden } = useUndoableDelete();
  const [creating, setCreating] = useState(false);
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
  return (
    <Section
      id="lists-title"
      title={translate("crm.server.lists.title")}
      action={
        <IconAction
          action="add"
          variant="default"
          label={translate("crm.server.lists.add")}
          aria-haspopup="dialog"
          type="button"
          onClick={() => setCreating(true)}
        />
      }
    >
      {lists.error ? (
        <ErrorState error={lists.error} onRetry={() => void lists.refetch()} />
      ) : null}
      {!lists.error && visible?.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={translate("crm.server.lists.empty")}
        />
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
      <ListCreateSheet
        open={creating}
        onOpenChange={setCreating}
        domains={domains.data ?? []}
      />
    </Section>
  );
};
