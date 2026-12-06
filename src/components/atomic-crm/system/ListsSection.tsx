import { useGetIdentity } from "ra-core";
import { useCallback, useState, type FormEvent } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { ErrorState } from "../misc/ErrorState";
import { IconAction } from "../misc/IconAction";
import { useUndoableDelete } from "../misc/undoableDelete";
import { classifyEntry } from "./classifyEntry";
import { Failure, InputBox, Loading, Section } from "./common";
import { useLoad, useSystemText } from "./hooks";
import { useSystemApi, type ListKind } from "./systemApi";

type Row = { key: string; address: string; kind: "ip" | "sender"; id: string };

const Column = ({
  list,
  accountId,
}: {
  list: ListKind;
  accountId: string | undefined;
}) => {
  const t = useSystemText();
  const api = useSystemApi();
  const { undoableDelete, isHidden } = useUndoableDelete();
  const [entry, setEntry] = useState("");
  const [error, setError] = useState<unknown>();
  const load = useCallback(async (): Promise<Row[]> => {
    const [ips, senders] = await Promise.all([
      api.listIps(list),
      accountId ? api.listSenders(accountId, list) : Promise.resolve([]),
    ]);
    return [
      ...senders.map((s) => ({
        key: `s:${s.id}`,
        address: s.address,
        kind: "sender" as const,
        id: s.id,
      })),
      ...ips.map((i) => ({
        key: `i:${i.id}`,
        address: i.address,
        kind: "ip" as const,
        id: i.id,
      })),
    ].sort((a, b) => a.address.localeCompare(b.address));
  }, [api, list, accountId]);
  const { data, error: loadError, pending, reload } = useLoad(load);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (entry.trim() === "") return;
    const { kind, address } = classifyEntry(entry);
    if (kind === "sender" && !accountId) return;
    setError(undefined);
    try {
      await (kind === "ip"
        ? api.addIp(list, address)
        : api.addSender(accountId!, list, address));
      setEntry("");
      reload();
    } catch (failure) {
      setError(failure);
    }
  };

  // The row disappears at once, a toast offers « Annuler », and the server is
  // called only when the toast ends.
  const remove = (row: Row) =>
    undoableDelete({
      id: row.key,
      message: t("lists.removed", "%{address} removed", {
        address: row.address,
      }),
      run: async () => {
        await (row.kind === "ip"
          ? api.removeIp(list, row.id)
          : api.removeSender(accountId!, list, row.id));
        reload();
      },
    });

  const rows = data?.filter((row) => !isHidden(row.key));
  const title =
    list === "allow"
      ? t("lists.allow", "Always allow")
      : t("lists.block", "Always block");
  const inputLabel =
    list === "allow"
      ? t("lists.allow_input", "Address, domain or IP to allow")
      : t("lists.block_input", "Address, domain or IP to block");

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h3 className="text-base font-semibold">{title}</h3>
      <form onSubmit={add} className="flex gap-2">
        <InputBox
          aria-label={inputLabel}
          placeholder={t("lists.placeholder", "address, domain or IP")}
          value={entry}
          onChange={(event) => setEntry(event.target.value)}
        />
        <IconAction
          action="add"
          variant="outline"
          label={t("lists.add", "Add")}
          type="submit"
          disabled={entry.trim() === ""}
        />
      </form>
      {error !== undefined && <Failure error={error} />}
      {pending ? (
        <Loading />
      ) : rows ? (
        rows.length === 0 ? (
          <p className="py-2 text-[13px] text-muted-foreground">
            {t("lists.empty", "No entry.")}
          </p>
        ) : (
          <ul>
            {rows.map((row) => (
              <li
                key={row.key}
                className="flex min-h-14 items-center gap-3 border-b border-border py-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block break-all font-mono text-[12.5px]">
                    {row.address}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {row.kind === "ip"
                      ? t("lists.kind_ip", "IP address, whole server")
                      : t("lists.kind_sender", "Sender, selected account")}
                  </span>
                </span>
                <IconAction
                  action="remove"
                  tone="destructive"
                  label={t("lists.remove", "Remove %{address}", {
                    address: row.address,
                  })}
                  onClick={() => remove(row)}
                />
              </li>
            ))}
          </ul>
        )
      ) : (
        <ErrorState error={loadError} onRetry={reload} />
      )}
    </div>
  );
};

export const ListsSection = () => {
  const t = useSystemText();
  const api = useSystemApi();
  const loadAccounts = useCallback(() => api.listAccounts(), [api]);
  const { data: accounts, error, pending, reload } = useLoad(loadAccounts);
  const [chosen, setChosen] = useState<string>();
  const { identity } = useGetIdentity();
  // The signed-in user's own account first, the first of the list otherwise.
  const own = accounts?.find((a) => a.email === identity?.id);
  const accountId = chosen ?? own?.id ?? accounts?.[0]?.id;
  const accountLabel = t("lists.account", "Account for sender entries");

  return (
    <Section title={t("lists.title", "Always allow and always block")}>
      {pending ? (
        <Loading />
      ) : accounts ? (
        <>
          <div className="flex max-w-[620px] flex-col gap-1.5">
            <span className="text-[13px] font-medium">{accountLabel}</span>
            <Select
              value={accountId ?? ""}
              onValueChange={(next) => next && setChosen(next)}
              items={accounts.map((a) => ({ value: a.id, label: a.email }))}
            >
              <SelectTrigger
                aria-label={accountLabel}
                className="w-full h-11 md:h-10 data-[size=default]:md:h-10"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p className="text-xs text-muted-foreground">
            {t(
              "lists.scope",
              "Sender addresses apply to the chosen account. IP addresses apply to the whole server.",
            )}
          </p>
          <div className="grid gap-8 [grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr))]">
            <Column list="allow" accountId={accountId} />
            <Column list="block" accountId={accountId} />
          </div>
        </>
      ) : (
        <ErrorState error={error} onRetry={reload} />
      )}
    </Section>
  );
};
