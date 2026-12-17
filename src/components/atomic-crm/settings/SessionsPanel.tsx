import { useLocale } from "ra-core";
import { useCallback, useEffect, useState } from "react";

import { Monitor } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { LoadingState } from "../misc/LoadingState";

import { SaveStatus } from "./common";
import { useT } from "./text";
import type { CrmSession, SettingsApi } from "./settingsApi";
import { IconAction } from "../misc/IconAction";
import { IconChip } from "./Tile";

/** Height of one session row; the loading state reserves one row. */
const SESSION_ROW_HEIGHT = 64;

/** The signed-in user's live sessions: the current one comes first and is marked, any other can be closed. */
export const SessionsPanel = ({ api }: { api: SettingsApi }) => {
  const t = useT();
  const locale = useLocale();
  const [sessions, setSessions] = useState<CrmSession[]>();
  const [state, setState] = useState("idle");
  const [loadError, setLoadError] = useState<unknown>(null);

  const load = useCallback(
    async () => setSessions(await api.sessions()),
    [api],
  );

  const fetchSessions = useCallback(() => {
    let live = true;
    setLoadError(null);
    api
      .sessions()
      .then((list) => live && setSessions(list))
      .catch((error) => live && setLoadError(error ?? new Error("failed")));
    return () => {
      live = false;
    };
  }, [api]);

  useEffect(() => fetchSessions(), [fetchSessions]);

  const close = async (ids: string[]) => {
    try {
      for (const id of ids) await api.closeSession(id);
      await load();
      setState("idle");
    } catch {
      setState("failed");
    }
  };

  const when = (ms: number) =>
    new Date(ms).toLocaleString(locale, {
      dateStyle: "long",
      timeStyle: "short",
    });
  const label = (s: CrmSession) =>
    `${s.device ?? t("sessions.unknown_device")} · ${s.browser ?? t("sessions.unknown_browser")}`;
  // Array.prototype.sort is stable: the other sessions keep the server order.
  const ordered = [...(sessions ?? [])].sort(
    (a, b) => Number(b.current) - Number(a.current),
  );
  const others = ordered.filter((s) => !s.current);

  return (
    <div className="flex max-w-3xl flex-col gap-3">
      {loadError ? (
        <ErrorState error={loadError} onRetry={fetchSessions} />
      ) : null}
      {sessions === undefined && !loadError && (
        <LoadingState height={SESSION_ROW_HEIGHT} />
      )}
      {sessions?.length === 0 && <EmptyState title={t("sessions.none")} />}
      <ul>
        {ordered.map((s) => (
          <li
            key={s.id}
            style={{ minHeight: SESSION_ROW_HEIGHT }}
            className="flex items-center gap-3 border-b border-border/60 py-3 last:border-b-0"
          >
            <IconChip icon={Monitor} />
            <div className="flex min-w-0 grow flex-col">
              <strong className="truncate font-medium">{label(s)}</strong>
              <span className="text-xs text-muted-foreground">
                {t("sessions.last_seen", { date: when(s.lastSeenAt) })}
              </span>
            </div>
            {s.current ? (
              <Badge variant="ok" className="shrink-0">
                {t("sessions.current")}
              </Badge>
            ) : (
              <IconAction
                action="closeSession"
                variant="outline"
                label={t("sessions.close_one", {
                  date: when(s.createdAt),
                })}
                type="button"
                onClick={() => void close([s.id])}
              />
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        {others.length > 0 && (
          <IconAction
            action="closeOtherSessions"
            variant="outline"
            label={t("sessions.close_others")}
            type="button"
            onClick={() => void close(others.map((s) => s.id))}
          />
        )}
        <SaveStatus state={state} />
      </div>
    </div>
  );
};
