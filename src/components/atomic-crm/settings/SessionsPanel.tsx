import { useLocale } from "ra-core";
import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";

import { SaveStatus } from "./common";
import { useT } from "./text";
import type { CrmSession, SettingsApi } from "./settingsApi";
import { IconAction } from "../misc/IconAction";

/** The signed-in user's live sessions: the current one is marked, any other can be closed. */
export const SessionsPanel = ({ api }: { api: SettingsApi }) => {
  const t = useT();
  const locale = useLocale();
  const [sessions, setSessions] = useState<CrmSession[]>();
  const [state, setState] = useState("idle");

  const load = useCallback(
    async () => setSessions(await api.sessions()),
    [api],
  );

  useEffect(() => {
    let live = true;
    api
      .sessions()
      .then((list) => live && setSessions(list))
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
  }, [api]);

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
  const others = (sessions ?? []).filter((s) => !s.current);

  return (
    <div className="flex max-w-[760px] flex-col gap-3">
      {sessions?.length === 0 && <EmptyState>{t("sessions.none")}</EmptyState>}
      <ul>
        {sessions?.map((s) => (
          <li
            key={s.id}
            className="flex flex-wrap items-center gap-3 border-b py-3"
          >
            <div className="flex min-w-0 grow basis-56 flex-col">
              <strong className="font-medium">
                {t("sessions.opened", { date: when(s.createdAt) })}
              </strong>
              <span className="text-xs text-muted-foreground">
                {t("sessions.last_seen", { date: when(s.lastSeenAt) })}
              </span>
            </div>
            {s.current ? (
              <Badge variant="ok">{t("sessions.current")}</Badge>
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
