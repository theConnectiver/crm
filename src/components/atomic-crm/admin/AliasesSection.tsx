import { ConfirmDeleteAction } from "../misc/ConfirmDeleteAction";
import { AtSign } from "lucide-react";
import { ResizableTable, ResizableTableHead } from "../misc/ResizableTable";
import { EmptyState } from "../misc/EmptyState";
import { useTranslate } from "ra-core";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import {
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import type { AdminAccount } from "./accountsApi";
import type { AdminDomain } from "./adminApi";
import { useServerApi } from "./serverApi";
import {
  AdminCreateSheet,
  ChoiceSelect,
  ErrorLine,
  FieldBlock,
  RequiredHint,
  Section,
  TextField,
  STACKED_TABLE,
} from "./serverUi";
import {
  KEYS,
  useAllAliases,
  useDomains,
  type OwnedAlias,
} from "./useServerData";
import { ErrorState } from "../misc/ErrorState";
import { IconAction } from "../misc/IconAction";
import { useUndoableDelete } from "../misc/undoableDelete";

/** The address shown for an alias: its full address, else its local name. */
const addressOf = (alias: OwnedAlias) => alias.address ?? alias.name;

const AliasRow = ({
  alias,
  onDelete,
}: {
  alias: OwnedAlias;
  onDelete: () => void;
}) => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: [...KEYS.aliases, alias.ownerId],
    });
  const toggle = useMutation({
    mutationFn: () =>
      api.setAliasEnabled(alias.ownerId, alias.key, !alias.enabled),
    onSuccess: refresh,
  });
  const address = addressOf(alias);
  return (
    <TableRow>
      <TableCell
        data-label={translate("crm.server.aliases.alias")}
        className="font-mono text-[12.5px]"
      >
        {address}{" "}
        {alias.enabled ? null : (
          <Badge variant="outline">
            {translate("crm.server.aliases.disabled")}
          </Badge>
        )}
        <ErrorLine error={toggle.error} />
      </TableCell>
      <TableCell data-label={translate("crm.server.aliases.owner")}>
        {alias.ownerEmail}
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-1">
          <IconAction
            action={alias.enabled ? "disable" : "enable"}
            label={translate(
              alias.enabled
                ? "crm.server.aliases.disable_named"
                : "crm.server.aliases.enable_named",
              { address },
            )}
            type="button"
            onClick={() => toggle.mutate()}
          />
          <ConfirmDeleteAction
            variant="outline"
            tone="danger"
            label={translate("crm.server.aliases.delete_named", {
              address,
            })}
            onConfirm={onDelete}
          />
        </div>
      </TableCell>
    </TableRow>
  );
};

/** The create-alias sheet: the local name, the domain and the account it is delivered to. */
const AliasCreateSheet = ({
  open,
  onOpenChange,
  domains,
  accounts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  domains: AdminDomain[];
  accounts: AdminAccount[];
}) => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const [local, setLocal] = useState("");
  const [domainId, setDomainId] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const chosenDomain = domainId || domains[0]?.id || "";
  const chosenOwner = ownerId || accounts[0]?.id || "";
  const localMissing = local.trim() === "";
  const domainMissing = chosenDomain === "";
  const ownerMissing = chosenOwner === "";
  const reset = () => {
    setLocal("");
    setDomainId("");
    setOwnerId("");
    setSubmitted(false);
  };
  const add = useMutation({
    mutationFn: () =>
      api.addAlias(chosenOwner, { name: local.trim(), domainId: chosenDomain }),
    onSuccess: () => {
      const owner = chosenOwner;
      reset();
      onOpenChange(false);
      return queryClient.invalidateQueries({
        queryKey: [...KEYS.aliases, owner],
      });
    },
  });
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      reset();
      add.reset();
    }
    onOpenChange(next);
  };
  const submit = () => {
    setSubmitted(true);
    if (localMissing || domainMissing || ownerMissing) return;
    add.mutate();
  };

  return (
    <AdminCreateSheet
      open={open}
      onOpenChange={handleOpenChange}
      title={translate("crm.server.aliases.sheet_title")}
      error={add.error}
      pending={add.isPending}
      onSubmit={submit}
    >
      <FieldBlock
        label={translate("crm.server.aliases.new")}
        hint={<RequiredHint show={submitted && localMissing} />}
      >
        <TextField
          data-autofocus
          autoComplete="off"
          aria-invalid={submitted && localMissing}
          value={local}
          onChange={(e) => setLocal(e.target.value)}
        />
      </FieldBlock>
      <ChoiceSelect
        label={translate("crm.server.aliases.domain")}
        value={chosenDomain}
        options={domains.map((d) => ({ value: d.id, label: d.name }))}
        onValueChange={setDomainId}
        hint={<RequiredHint show={submitted && domainMissing} />}
      />
      <ChoiceSelect
        label={translate("crm.server.aliases.deliver_to")}
        value={chosenOwner}
        options={accounts.map((a) => ({ value: a.id, label: a.email }))}
        onValueChange={setOwnerId}
        hint={<RequiredHint show={submitted && ownerMissing} />}
      />
    </AdminCreateSheet>
  );
};

/** Email aliases of the accounts: list, add (header "+" opens a sheet), enable, delete. */
export const AliasesSection = () => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const domains = useDomains();
  const { accounts, aliases, error } = useAllAliases();
  const { undoableDelete, isHidden } = useUndoableDelete();
  const [creating, setCreating] = useState(false);
  const rowId = (alias: OwnedAlias) => `${alias.ownerId}-${alias.key}`;
  const visible = aliases.filter((alias) => !isHidden(rowId(alias)));
  const retry = () => {
    void queryClient.invalidateQueries({ queryKey: KEYS.accounts });
    void queryClient.invalidateQueries({ queryKey: KEYS.aliases });
  };
  // The row goes at once; the DELETE is sent when the "Annuler" toast expires.
  // The server audits the deletion first.
  const removeAlias = (alias: OwnedAlias) =>
    undoableDelete({
      id: rowId(alias),
      message: translate("crm.server.aliases.deleted", {
        address: addressOf(alias),
      }),
      run: async () => {
        await api.deleteAlias(alias.ownerId, alias.key);
        await queryClient.invalidateQueries({
          queryKey: [...KEYS.aliases, alias.ownerId],
        });
      },
    });

  return (
    <Section
      id="aliases-title"
      title={translate("crm.server.aliases.title")}
      action={
        <IconAction
          action="add"
          variant="default"
          label={translate("crm.server.aliases.add")}
          aria-haspopup="dialog"
          type="button"
          onClick={() => setCreating(true)}
        />
      }
    >
      {error ? (
        <ErrorState error={error} onRetry={retry} />
      ) : accounts && visible.length === 0 ? (
        <EmptyState
          icon={AtSign}
          title={translate("crm.server.aliases.empty")}
        />
      ) : (
        <ResizableTable
          storeKey="crm.table.AliasesSection.1.widths"
          className={STACKED_TABLE}
        >
          <TableHeader>
            <TableRow>
              <ResizableTableHead>
                {translate("crm.server.aliases.alias")}
              </ResizableTableHead>
              <ResizableTableHead>
                {translate("crm.server.aliases.owner")}
              </ResizableTableHead>
              <ResizableTableHead>
                <span className="sr-only">
                  {translate("crm.server.dns.actions")}
                </span>
              </ResizableTableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((alias) => (
              <AliasRow
                key={rowId(alias)}
                alias={alias}
                onDelete={() => removeAlias(alias)}
              />
            ))}
          </TableBody>
        </ResizableTable>
      )}
      <AliasCreateSheet
        open={creating}
        onOpenChange={setCreating}
        domains={domains.data ?? []}
        accounts={accounts ?? []}
      />
    </Section>
  );
};
