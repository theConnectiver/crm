import { useState } from "react";
import { useTranslate } from "ra-core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useAdminApi } from "./adminApi";
import { useAccountsApi, type AdminAccount } from "./accountsApi";
import { formatBytes } from "./serverFormat";
import { ErrorLine, TextField, SelectField } from "./serverUi";
import { IconAction } from "../misc/IconAction";
import { UNDO_DELAY_LONG_MS, useUndoableDelete } from "../misc/undoableDelete";

/** Same minimum as the server (access-control review). */
const MIN_PASSWORD = 15;

const PasswordHint = ({ value }: { value: string }) => {
  const translate = useTranslate();
  return value.length > 0 && value.length < MIN_PASSWORD ? (
    <p role="alert" className="text-sm text-destructive">
      {translate("crm.admin.accounts.password_too_short", {
        min: MIN_PASSWORD,
      })}
    </p>
  ) : null;
};

const KEY = ["admin", "accounts"];
const GB = 1024 ** 3;

const AccountRow = ({
  account,
  onDelete,
}: {
  account: AdminAccount;
  onDelete: () => void;
}) => {
  const translate = useTranslate();
  const api = useAccountsApi();
  const queryClient = useQueryClient();
  const [settingPassword, setSettingPassword] = useState(false);
  const [password, setPassword] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
  const adopt = useMutation({
    mutationFn: () => api.adopt([account.id]),
    onSuccess: refresh,
  });
  const toggle = useMutation({
    mutationFn: () => api.update(account.id, { disabled: !account.disabled }),
    onSuccess: refresh,
  });
  const setPasswordMutation = useMutation({
    mutationFn: () => api.setPassword(account.id, password),
    onSuccess: () => {
      setPassword("");
      setSettingPassword(false);
      return refresh();
    },
  });
  const error = adopt.error ?? toggle.error ?? setPasswordMutation.error;
  const state = [
    account.adopted ? null : translate("crm.admin.accounts.not_adopted"),
    account.disabled ? translate("crm.admin.accounts.disabled") : null,
    account.hasPassword ? null : translate("crm.admin.accounts.no_password"),
  ].filter(Boolean);

  return (
    <li className="flex flex-col py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium">{account.email}</div>
          <div className="text-sm text-muted-foreground">
            {[
              account.role
                ? translate(`crm.admin.accounts.role_${account.role}`)
                : null,
              ...state,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
          <div className="text-xs text-muted-foreground">
            {account.quotaBytes
              ? translate("crm.server.accounts.usage_of", {
                  used: formatBytes(account.usedBytes),
                  quota: formatBytes(account.quotaBytes),
                })
              : translate("crm.server.accounts.usage", {
                  used: formatBytes(account.usedBytes),
                })}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {account.adopted ? null : (
            <IconAction
              action="adopt"
              label={translate("crm.admin.accounts.adopt_named", {
                name: account.email,
              })}
              type="button"
              onClick={() => adopt.mutate()}
            />
          )}
          <IconAction
            action="setPassword"
            label={translate("crm.admin.accounts.password_named", {
              name: account.email,
            })}
            type="button"
            onClick={() => setSettingPassword((v) => !v)}
            aria-expanded={settingPassword}
          />
          {account.adopted ? (
            <IconAction
              action={account.disabled ? "enable" : "disable"}
              label={translate(
                account.disabled
                  ? "crm.admin.accounts.enable_named"
                  : "crm.admin.accounts.disable_named",
                { name: account.email },
              )}
              type="button"
              onClick={() => toggle.mutate()}
            />
          ) : null}
          <IconAction
            action="trash"
            tone="danger"
            label={translate("crm.admin.delete_named", {
              name: account.email,
            })}
            type="button"
            onClick={onDelete}
          />
        </div>
      </div>
      <ErrorLine error={error} />
      {settingPassword ? (
        <form
          className="flex flex-wrap items-end gap-2 pt-2"
          onSubmit={(event) => {
            event.preventDefault();
            setPasswordMutation.mutate();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {translate("crm.admin.accounts.new_password")}
            <TextField
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <PasswordHint value={password} />
          </label>
          <IconAction
            action="save"
            variant="default"
            label={translate("crm.admin.save")}
            type="submit"
            disabled={
              setPasswordMutation.isPending || password.length < MIN_PASSWORD
            }
          />
        </form>
      ) : null}
    </li>
  );
};

/**
 * Accounts of the platform: list, create, adopt, disable, set a password,
 * delete (AD3). The password is typed here by the super-admin and goes to the
 * server once; nothing keeps it.
 */
export const AccountsPanel = () => {
  const translate = useTranslate();
  const api = useAccountsApi();
  const adminApi = useAdminApi();
  const queryClient = useQueryClient();
  const accounts = useQuery({ queryKey: KEY, queryFn: api.list });
  const domains = useQuery({
    queryKey: ["admin", "domains"],
    queryFn: adminApi.listDomains,
  });
  const [name, setName] = useState("");
  const [domainId, setDomainId] = useState("");
  const [quota, setQuota] = useState("");
  const [password, setPassword] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
  const chosenDomain = domainId || domains.data?.[0]?.id || "";
  const create = useMutation({
    mutationFn: () =>
      api.create({
        name: name.trim(),
        domainId: chosenDomain,
        password,
        ...(quota.trim() && Number(quota) > 0
          ? { quotaBytes: Math.round(Number(quota) * GB) }
          : {}),
      }),
    onSuccess: () => {
      setName("");
      setQuota("");
      setPassword("");
      return refresh();
    },
  });
  const adoptAll = useMutation({
    mutationFn: () => api.adopt(),
    onSuccess: refresh,
  });
  const { undoableDelete, isHidden } = useUndoableDelete();
  const visible = accounts.data?.filter((a) => !isHidden(a.id));
  // The row goes at once; the DELETE is sent when the "Annuler" toast expires.
  // The server audits the deletion with a snapshot first.
  const removeAccount = (account: AdminAccount) =>
    undoableDelete({
      id: account.id,
      message: translate("crm.admin.accounts.deleted", {
        name: account.email,
      }),
      delayMs: UNDO_DELAY_LONG_MS,
      run: async () => {
        await api.remove(account.id);
        await refresh();
      },
    });
  const error = accounts.error ?? create.error ?? adoptAll.error;
  const waiting = visible?.filter((a) => !a.adopted).length ?? 0;

  return (
    <section aria-labelledby="admin-accounts" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="admin-accounts" className="text-lg font-semibold">
          {translate("crm.admin.accounts.title")}
        </h2>
        {waiting > 0 ? (
          <IconAction
            action="adoptAll"
            variant="outline"
            label={translate("crm.admin.accounts.adopt_all", {
              smart_count: waiting,
            })}
            type="button"
            onClick={() => adoptAll.mutate()}
            disabled={adoptAll.isPending}
          />
        ) : null}
      </div>
      <ErrorLine error={error} />
      {visible?.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {translate("crm.admin.accounts.empty")}
        </p>
      ) : null}
      <ul className="flex flex-col divide-y">
        {visible?.map((account) => (
          <AccountRow
            key={account.id}
            account={account}
            onDelete={() => removeAccount(account)}
          />
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2 pt-2"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.admin.accounts.name")}
          <TextField value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.admin.accounts.domain")}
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
          {translate("crm.admin.accounts.quota")}
          <TextField
            type="number"
            min="0"
            value={quota}
            onChange={(e) => setQuota(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.admin.accounts.initial_password")}
          <TextField
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <PasswordHint value={password} />
        </label>
        <IconAction
          action="add"
          variant="default"
          label={translate("crm.admin.accounts.add")}
          type="submit"
          disabled={
            create.isPending ||
            name.trim() === "" ||
            chosenDomain === "" ||
            password.length < MIN_PASSWORD
          }
        />
      </form>
    </section>
  );
};
