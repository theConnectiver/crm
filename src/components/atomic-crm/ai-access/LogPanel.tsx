import { useLocale, useTranslate } from "ra-core";
import { useEffect, useState } from "react";

import { EmptyState } from "@/components/ui/empty-state";

import type { AiAccessApi, ApiKey, LogEntry } from "./aiAccessApi";

type Props = {
  api: AiAccessApi;
  keys: ApiKey[] | undefined;
  /** Bumped by the page after a change, so the log reloads. */
  version: number;
};

/** The actions of the API keys, newest first, optionally for one key. */
export const LogPanel = ({ api, keys, version }: Props) => {
  const translate = useTranslate();
  const locale = useLocale();
  const t = (key: string, args: object = {}) =>
    translate(`crm.ai_access.${key}`, args);

  const [keyId, setKeyId] = useState<number>();
  const [rows, setRows] = useState<LogEntry[]>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .log(keyId)
      .then((list) => live && (setRows(list), setFailed(false)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [api, keyId, version]);

  const nameOf = (id: number) =>
    keys?.find((k) => k.id === id)?.name ?? `#${id}`;
  const when = (iso: string) =>
    new Date(iso).toLocaleString(locale, {
      dateStyle: "short",
      timeStyle: "medium",
    });
  const action = (value: string) =>
    ["create", "update", "delete"].includes(value)
      ? t(`action_${value}`)
      : value;

  return (
    <div className="flex flex-col gap-3.5">
      <fieldset className="flex flex-wrap items-center gap-x-4">
        <legend className="text-xs font-semibold">{t("log_key")}</legend>
        {[{ id: undefined, name: t("log_all") }, ...(keys ?? [])].map((k) => (
          <label
            key={k.id ?? "all"}
            className="flex items-center gap-2.5 min-h-11"
          >
            <input
              type="radio"
              name="log-key"
              className="size-5 shrink-0 accent-primary"
              checked={keyId === k.id}
              onChange={() => setKeyId(k.id)}
            />
            {k.name}
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-muted-foreground">{t("log_note")}</p>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t("error")}
        </p>
      )}
      {rows?.length === 0 && <EmptyState>{t("log_empty")}</EmptyState>}
      {rows && rows.length > 0 && (
        <div>
          <div
            aria-hidden
            className="hidden md:grid grid-cols-[11rem_12rem_9rem_1fr] gap-x-3 px-1 py-2 text-xs font-semibold text-muted-foreground"
          >
            {["log_time", "log_key", "log_action", "log_target"].map((head) => (
              <span key={head}>{t(head)}</span>
            ))}
          </div>
          <ul>
            {rows.map((row) => (
              <li
                key={row.id}
                className="grid grid-cols-1 gap-y-0.5 border-b px-1 py-2.5 text-[13px] md:grid-cols-[11rem_12rem_9rem_1fr] md:gap-x-3"
              >
                <span className="text-muted-foreground">{when(row.at)}</span>
                <span className="font-medium md:font-normal">
                  {nameOf(row.keyId)}
                </span>
                <span>{action(row.action)}</span>
                <span className="font-mono text-[12.5px] break-all">
                  {row.entity} #{row.recordId}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
