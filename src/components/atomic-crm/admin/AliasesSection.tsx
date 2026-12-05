import { useTranslate } from "ra-core";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { useServerApi } from "./serverApi";
import {
  ErrorLine,
  Section,
  TextField,
  SelectField,
  STACKED_TABLE,
} from "./serverUi";
import {
  KEYS,
  useAllAliases,
  useDomains,
  type OwnedAlias,
} from "./useServerData";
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
          <IconAction
            action="trash"
            variant="outline"
            tone="danger"
            label={translate("crm.server.aliases.delete_named", {
              address,
            })}
            type="button"
            onClick={onDelete}
          />
        </div>
      </TableCell>
    </TableRow>
  );
};

/** Email aliases of the accounts: list, add, enable, delete. */
export const AliasesSection = () => {
  const translate = useTranslate();
  const api = useServerApi();
  const queryClient = useQueryClient();
  const domains = useDomains();
  const { accounts, aliases, error } = useAllAliases();
  const { undoableDelete, isHidden } = useUndoableDelete();
  const rowId = (alias: OwnedAlias) => `${alias.ownerId}-${alias.key}`;
  const visible = aliases.filter((alias) => !isHidden(rowId(alias)));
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
  const [local, setLocal] = useState("");
  const [domainId, setDomainId] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const chosenDomain = domainId || domains.data?.[0]?.id || "";
  const chosenOwner = ownerId || accounts?.[0]?.id || "";
  const add = useMutation({
    mutationFn: () =>
      api.addAlias(chosenOwner, { name: local.trim(), domainId: chosenDomain }),
    onSuccess: () => {
      setLocal("");
      return queryClient.invalidateQueries({
        queryKey: [...KEYS.aliases, chosenOwner],
      });
    },
  });

  return (
    <Section id="aliases-title" title={translate("crm.server.aliases.title")}>
      <ErrorLine error={error ?? add.error} />
      {accounts && visible.length === 0 ? (
        <EmptyState>{translate("crm.server.aliases.empty")}</EmptyState>
      ) : (
        <Table className={STACKED_TABLE}>
          <TableHeader>
            <TableRow>
              <TableHead>{translate("crm.server.aliases.alias")}</TableHead>
              <TableHead>{translate("crm.server.aliases.owner")}</TableHead>
              <TableHead>
                <span className="sr-only">
                  {translate("crm.server.dns.actions")}
                </span>
              </TableHead>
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
        </Table>
      )}
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          add.mutate();
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.server.aliases.new")}
          <TextField value={local} onChange={(e) => setLocal(e.target.value)} />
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
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.server.aliases.deliver_to")}
          <SelectField
            value={chosenOwner}
            onChange={(e) => setOwnerId(e.target.value)}
          >
            {accounts?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.email}
              </option>
            ))}
          </SelectField>
        </label>
        <IconAction
          action="add"
          variant="default"
          label={translate("crm.server.aliases.add")}
          type="submit"
          disabled={
            add.isPending ||
            local.trim() === "" ||
            chosenDomain === "" ||
            chosenOwner === ""
          }
        />
      </form>
    </Section>
  );
};
