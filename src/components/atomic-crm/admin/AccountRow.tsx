import { useState, type FormEvent } from "react";
import { useTranslate } from "ra-core";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";

import { useAccountsApi, type AdminAccount } from "./accountsApi";
import { formatBytes } from "./serverFormat";
import {
  ErrorLine,
  FieldBlock,
  MIN_PASSWORD,
  PasswordHint,
  RequiredHint,
  TextField,
  SERVER_ROW_HEIGHT,
} from "./serverUi";
import { KEYS } from "./useServerData";
import { IconAction } from "../misc/IconAction";

type Status = {
  key: "disabled" | "not_adopted" | "no_password" | "active";
  variant: "ok" | "warning" | "error";
};

/** What is wrong with the account, most serious first; "active" when nothing is. */
const statusesOf = (account: AdminAccount): Status[] => {
  const found: Status[] = [];
  if (account.disabled) found.push({ key: "disabled", variant: "error" });
  if (!account.adopted) found.push({ key: "not_adopted", variant: "warning" });
  if (!account.hasPassword)
    found.push({ key: "no_password", variant: "warning" });
  return found.length > 0 ? found : [{ key: "active", variant: "ok" }];
};

/**
 * One account: a 56 px row (avatar, address, status badges, role, usage, quota
 * bar) and its icons, the red delete icon set apart. Below 768 px the icons
 * wrap under the text instead of squeezing the address.
 */
export const AccountRow = ({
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
  const [submitted, setSubmitted] = useState(false);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: KEYS.accounts });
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
      setSubmitted(false);
      setSettingPassword(false);
      return refresh();
    },
  });
  const error = adopt.error ?? toggle.error ?? setPasswordMutation.error;
  const quotaPercent = account.quotaBytes
    ? Math.min(100, Math.ceil((account.usedBytes / account.quotaBytes) * 100))
    : null;
  const submitPassword = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (password.length < MIN_PASSWORD) return;
    setPasswordMutation.mutate();
  };

  return (
    <li className="flex flex-col">
      <div
        data-slot="account-row"
        style={{ minHeight: SERVER_ROW_HEIGHT }}
        className="-mx-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-2 py-2 motion-safe:transition-colors hover:bg-muted/50"
      >
        <Avatar size="lg" aria-hidden="true" className="bg-brand-soft">
          <AvatarFallback>
            {account.email.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-1 basis-48 flex-col">
          <span className="truncate text-sm font-medium">{account.email}</span>
          <div className="flex min-h-5 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            {statusesOf(account).map((status) => (
              <Badge key={status.key} variant={status.variant}>
                {translate(`crm.admin.accounts.status_${status.key}`)}
              </Badge>
            ))}
            {account.role ? (
              <span>
                {translate(`crm.admin.accounts.role_${account.role}`)}
              </span>
            ) : null}
            <span>
              {account.quotaBytes
                ? translate("crm.server.accounts.usage_of", {
                    used: formatBytes(account.usedBytes),
                    quota: formatBytes(account.quotaBytes),
                  })
                : translate("crm.server.accounts.usage", {
                    used: formatBytes(account.usedBytes),
                  })}
            </span>
            {quotaPercent !== null ? (
              <Progress
                className="w-24"
                value={quotaPercent}
                aria-label={translate("crm.admin.accounts.quota_use", {
                  percent: quotaPercent,
                })}
              />
            ) : null}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1">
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
            className="ml-3"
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
          noValidate
          className="flex flex-wrap items-start gap-2 pb-3"
          onSubmit={submitPassword}
        >
          <FieldBlock
            label={translate("crm.admin.accounts.new_password")}
            hint={
              <>
                <RequiredHint show={submitted && password === ""} />
                <PasswordHint value={password} />
              </>
            }
          >
            <TextField
              type="password"
              autoComplete="new-password"
              aria-invalid={submitted && password.length < MIN_PASSWORD}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </FieldBlock>
          <IconAction
            action="save"
            variant="default"
            className="mt-6"
            label={translate("crm.admin.save")}
            type="submit"
            disabled={setPasswordMutation.isPending}
          />
        </form>
      ) : null}
    </li>
  );
};
