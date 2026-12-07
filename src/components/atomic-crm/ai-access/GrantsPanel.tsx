import { Plug } from "lucide-react";
import { useTranslate } from "ra-core";
import { useCallback, useEffect, useState } from "react";

import { useUndoableDelete } from "../misc/undoableDelete";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { IconAction } from "../misc/IconAction";
import { useLongDate } from "../phones/useLongDate";
import { IconChip, RowsSkeleton } from "../settings/Tile";
import type { OAuthGrant } from "./aiAccessApi";

type GrantsApi = {
  grants: () => Promise<OAuthGrant[]>;
  revokeGrant: (id: number) => Promise<void>;
};

/**
 * Connected AI applications. The server lists the caller's own grants (the
 * super-admin gets everyone's, hence `showUser`). Revoking hides the row at
 * once and sends the DELETE when the "Annuler" toast ends.
 */
export const GrantsPanel = ({
  api,
  showUser = false,
}: {
  api: GrantsApi;
  showUser?: boolean;
}) => {
  const translate = useTranslate();
  const t = (key: string, args: object = {}) =>
    translate(`crm.ai_access.${key}`, args);
  const formatDate = useLongDate();
  const [grants, setGrants] = useState<OAuthGrant[]>();
  const [failure, setFailure] = useState<{ error: unknown }>();
  const { undoableDelete, isHidden } = useUndoableDelete();

  const load = useCallback(
    () =>
      api
        .grants()
        .then((list) => (setGrants(list), setFailure(undefined)))
        .catch((error) => setFailure({ error })),
    [api],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const scopeLabel = (scope: string) => {
    const key = `crm.ai_access.scopes.${scope.replace(":", "_")}`;
    const label = translate(key, { _: scope });
    return label === key ? scope : label;
  };

  const revoke = (grant: OAuthGrant) =>
    undoableDelete({
      id: grant.id,
      message: t("grant_revoked", { name: grant.clientName }),
      run: async () => {
        await api.revokeGrant(grant.id);
        await load();
      },
    });

  if (failure) {
    return <ErrorState error={failure.error} onRetry={() => void load()} />;
  }
  const rows = grants?.filter((g) => !isHidden(g.id));
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">{t("grants_note")}</p>
      {rows === undefined && (
        <RowsSkeleton label={translate("crm.errors.loading")} />
      )}
      {rows?.length === 0 && (
        <EmptyState
          icon={Plug}
          title={t("no_grants")}
          hint={t("no_grants_hint")}
        />
      )}
      <ul>
        {rows?.map((grant) => (
          <li
            key={grant.id}
            className="flex items-center gap-3 border-b border-border/60 py-3 last:border-b-0"
          >
            <IconChip icon={Plug} />
            <div className="flex min-w-0 grow flex-col">
              <strong className="font-medium break-words">
                {grant.clientName}
              </strong>
              {showUser && (
                <span className="text-xs text-muted-foreground break-all">
                  {grant.userEmail}
                </span>
              )}
              <span className="text-xs text-muted-foreground">
                {grant.scopes.map(scopeLabel).join(" · ")}
              </span>
              <span className="text-xs text-muted-foreground">
                {t("created_on", { date: formatDate(grant.createdAt) })}
                {" · "}
                {grant.lastUsedAt
                  ? t("status_used", { date: formatDate(grant.lastUsedAt) })
                  : t("status_unused")}
              </span>
            </div>
            <IconAction
              action="revoke"
              variant="outline"
              tone="danger"
              label={t("revoke_key", { name: grant.clientName })}
              type="button"
              onClick={() => revoke(grant)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
};
