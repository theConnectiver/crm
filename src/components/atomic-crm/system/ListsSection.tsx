import { XIcon } from "lucide-react";
import { useGetIdentity } from "ra-core";
import { useCallback, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";

import { Failure, InputBox, Loading, Section, SelectBox } from "./common";
import { useLoad, useSystemText } from "./hooks";
import { classifyEntry } from "./classifyEntry";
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

  const act = async (work: () => Promise<unknown>) => {
    setError(undefined);
    try {
      await work();
      reload();
      return true;
    } catch (failure) {
      setError(failure);
      return false;
    }
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (entry.trim() === "") return;
    const { kind, address } = classifyEntry(entry);
    if (kind === "sender" && !accountId) return;
    const done = await act(() =>
      kind === "ip"
        ? api.addIp(list, address)
        : api.addSender(accountId!, list, address),
    );
    if (done) setEntry("");
  };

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
        <Button type="submit" variant="outline" disabled={entry.trim() === ""}>
          {t("lists.add", "Add")}
        </Button>
      </form>
      {error !== undefined && <Failure error={error} />}
      {pending ? (
        <Loading />
      ) : data ? (
        data.length === 0 ? (
          <p className="py-2 text-[13px] text-muted-foreground">
            {t("lists.empty", "No entry.")}
          </p>
        ) : (
          <ul>
            {data.map((row) => (
              <li
                key={row.key}
                className="flex items-center gap-3 border-b border-border py-1.5"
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
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("lists.remove", "Remove %{address}", {
                    address: row.address,
                  })}
                  onClick={() =>
                    act(() =>
                      row.kind === "ip"
                        ? api.removeIp(list, row.id)
                        : api.removeSender(accountId!, list, row.id),
                    )
                  }
                >
                  <XIcon aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )
      ) : (
        <Failure error={loadError} />
      )}
    </div>
  );
};

export const ListsSection = () => {
  const t = useSystemText();
  const api = useSystemApi();
  const loadAccounts = useCallback(() => api.listAccounts(), [api]);
  const { data: accounts, error, pending } = useLoad(loadAccounts);
  const [chosen, setChosen] = useState<string>();
  const { identity } = useGetIdentity();
  // The signed-in user's own account first, the first of the list otherwise.
  const own = accounts?.find((a) => a.email === identity?.id);
  const accountId = chosen ?? own?.id ?? accounts?.[0]?.id;

  return (
    <Section title={t("lists.title", "Always allow and always block")}>
      {pending ? (
        <Loading />
      ) : accounts ? (
        <>
          <label className="flex max-w-[620px] flex-col gap-1.5 text-[13px] font-medium">
            {t("lists.account", "Account for sender entries")}
            <SelectBox
              value={accountId ?? ""}
              onChange={(event) => setChosen(event.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.email}
                </option>
              ))}
            </SelectBox>
          </label>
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
        <Failure error={error} />
      )}
    </Section>
  );
};
