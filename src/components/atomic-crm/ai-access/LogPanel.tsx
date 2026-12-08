import { Bot } from "lucide-react";
import { useLocale, useTranslate } from "ra-core";
import { useEffect, useState } from "react";

import { Segmented, SegmentedItem } from "@/components/ui/segmented";

import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import type { AiAccessApi, ApiKey, LogEntry } from "./aiAccessApi";

type Props = {
  api: AiAccessApi;
  keys: ApiKey[] | undefined;
  /** Bumped by the page after a change, so the log reloads. */
  version: number;
};

const ALL = "all";

/** The actions of the API keys, newest first, optionally for one key. */
export const LogPanel = ({ api, keys, version }: Props) => {
  const translate = useTranslate();
  const locale = useLocale();
  const t = (key: string, args: object = {}) =>
    translate(`crm.ai_access.${key}`, args);

  const [keyId, setKeyId] = useState<number>();
  const [rows, setRows] = useState<LogEntry[]>();
  const [failure, setFailure] = useState<{ error: unknown }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .log(keyId)
      .then((list) => live && (setRows(list), setFailure(undefined)))
      .catch((error) => live && setFailure({ error }));
    return () => {
      live = false;
    };
  }, [api, keyId, version, attempt]);

  const nameOf = (row: LogEntry) =>
    row.keyId === null
      ? (row.client ?? "")
      : (keys?.find((k) => k.id === row.keyId)?.name ?? `#${row.keyId}`);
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
      <div className="flex flex-col gap-1.5">
        <span id="log-key" className="text-xs font-semibold">
          {t("log_key")}
        </span>
        <Segmented
          aria-labelledby="log-key"
          className="flex-wrap"
          value={keyId === undefined ? ALL : String(keyId)}
          onValueChange={(value) =>
            setKeyId(value === ALL ? undefined : Number(value))
          }
        >
          {[{ id: undefined, name: t("log_all") }, ...(keys ?? [])].map((k) => (
            <SegmentedItem
              key={k.id ?? ALL}
              value={k.id === undefined ? ALL : String(k.id)}
            >
              <span className="truncate">{k.name}</span>
            </SegmentedItem>
          ))}
        </Segmented>
      </div>
      <p className="text-xs text-muted-foreground">{t("log_note")}</p>
      {failure ? (
        <ErrorState
          error={failure.error}
          onRetry={() => {
            setFailure(undefined);
            setAttempt((n) => n + 1);
          }}
        />
      ) : (
        <>
          {rows?.length === 0 && (
            <EmptyState icon={Bot} title={t("log_empty")} />
          )}
          {rows && rows.length > 0 && (
            <div>
              <div
                aria-hidden
                className="hidden md:grid grid-cols-[11rem_12rem_9rem_1fr] gap-x-3 px-1 py-2 text-xs font-semibold text-muted-foreground"
              >
                {["log_time", "log_source", "log_action", "log_target"].map(
                  (head) => (
                    <span key={head}>{t(head)}</span>
                  ),
                )}
              </div>
              <ul>
                {rows.map((row) => (
                  <li
                    key={row.id}
                    className="grid grid-cols-1 gap-y-0.5 border-b border-border/60 px-1 py-2.5 text-[13px] last:border-b-0 md:grid-cols-[11rem_12rem_9rem_1fr] md:gap-x-3"
                  >
                    <span className="text-muted-foreground">
                      {when(row.at)}
                    </span>
                    <span className="font-medium md:font-normal">
                      {nameOf(row)}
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
        </>
      )}
    </div>
  );
};
