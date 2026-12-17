import { Users } from "lucide-react";
import { LoadingState } from "../misc/LoadingState";
import { EmptyState } from "../misc/EmptyState";
import { useState } from "react";
import { useTranslate } from "ra-core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { cn } from "@/lib/utils";
import { AccountCreateSheet } from "./AccountCreateSheet";
import { AccountRow } from "./AccountRow";
import { useAccountsApi, type AdminAccount } from "./accountsApi";
import { ErrorLine, SERVER_LIST_LOADING_HEIGHT, TILE } from "./serverUi";
import { KEYS, useDomains } from "./useServerData";
import { ErrorState } from "../misc/ErrorState";
import { IconAction } from "../misc/IconAction";
import { UNDO_DELAY_LONG_MS, useUndoableDelete } from "../misc/undoableDelete";

/**
 * Accounts of the platform: list, create (header "+" opens a sheet), adopt,
 * disable, set a password, delete (AD3). The password is typed by the
 * super-admin and goes to the server once; nothing keeps it.
 */
export const AccountsPanel = () => {
  const translate = useTranslate();
  const api = useAccountsApi();
  const queryClient = useQueryClient();
  const accounts = useQuery({ queryKey: KEYS.accounts, queryFn: api.list });
  const domains = useDomains();
  const [creating, setCreating] = useState(false);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: KEYS.accounts });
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
  const waiting = visible?.filter((a) => !a.adopted).length ?? 0;

  return (
    <section
      aria-labelledby="admin-accounts"
      className={cn(TILE, "flex flex-col gap-2 p-5")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="admin-accounts"
          className="text-lg font-semibold tracking-tight"
        >
          {translate("crm.admin.accounts.title")}
        </h2>
        <div className="flex items-center gap-2">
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
          <IconAction
            action="add"
            variant="default"
            label={translate("crm.admin.accounts.add")}
            aria-haspopup="dialog"
            type="button"
            onClick={() => setCreating(true)}
          />
        </div>
      </div>
      <ErrorLine error={adoptAll.error} />
      {accounts.error ? (
        <ErrorState
          error={accounts.error}
          onRetry={() => void accounts.refetch()}
        />
      ) : null}
      {!accounts.error && visible?.length === 0 ? (
        <EmptyState
          icon={Users}
          title={translate("crm.admin.accounts.empty")}
        />
      ) : null}
      {accounts.isLoading ? (
        <LoadingState height={SERVER_LIST_LOADING_HEIGHT} />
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
      <AccountCreateSheet
        open={creating}
        onOpenChange={setCreating}
        domains={domains.data ?? []}
      />
    </section>
  );
};
