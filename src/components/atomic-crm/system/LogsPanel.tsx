import { useCallback, useState, type FormEvent } from "react";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";

import { InputBox, Loading, SubTabs } from "./common";
import { formatDayTime, useLoad, useServerWord, useSystemText } from "./hooks";
import { useSystemApi, type LogLevel } from "./systemApi";
import { IconAction } from "../misc/IconAction";

type LevelChoice = "all" | LogLevel;

const badgeFor = (level: string) =>
  level === "error" ? "error" : level === "warn" ? "warning" : "outline";

const Lines = ({ level, q }: { level: LevelChoice; q: string }) => {
  const t = useSystemText();
  const word = useServerWord();
  const api = useSystemApi();
  const load = useCallback(
    () =>
      api.listLogs({
        ...(level === "all" ? {} : { level }),
        ...(q === "" ? {} : { q }),
      }),
    [api, level, q],
  );
  const { data, pending, reload } = useLoad(load);

  if (pending) return <Loading />;
  // Whatever the cause (the mail server does not answer, the log is closed),
  // the screen says so in one sentence and offers to try again.
  if (!data) {
    return (
      <EmptyState
        role="status"
        title={t("logs.unavailable_title", "Logs unavailable")}
        action={
          <IconAction
            action="retry"
            variant="outline"
            label={t("logs.retry", "Try again")}
            onClick={reload}
          />
        }
      >
        {t(
          "logs.unavailable",
          "The mail server does not answer, so its logs cannot be read for now.",
        )}
      </EmptyState>
    );
  }
  if (data.lines.length === 0) {
    return <EmptyState>{t("logs.empty", "No line matches.")}</EmptyState>;
  }
  return (
    <div className="flex flex-col">
      {data.partial && (
        <p className="pb-2 text-xs text-muted-foreground">
          {t(
            "logs.partial",
            "The search covers only the %{count} latest entries.",
            { count: data.scanned },
          )}
        </p>
      )}
      <ul>
        {data.lines.map((line, i) => (
          <li
            key={`${line.timestamp}-${i}`}
            className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border py-2"
          >
            <span className="font-mono text-[12.5px] text-muted-foreground">
              {formatDayTime(line.timestamp)}
            </span>
            <Badge variant={badgeFor(line.level)}>
              {word("level", line.level)}
            </Badge>
            <span className="font-mono text-[12.5px] font-semibold">
              {line.event}
            </span>
            <span className="min-w-0 flex-[1_1_320px] break-words font-mono text-[12.5px]">
              {line.details}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};

export const LogsPanel = () => {
  const t = useSystemText();
  const [level, setLevel] = useState<LevelChoice>("all");
  const [draft, setDraft] = useState("");
  const [q, setQ] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setQ(draft.trim());
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-[1_1_320px]">
          <SubTabs
            label={t("logs.level", "Level")}
            value={level}
            onChange={setLevel}
            options={[
              { value: "all", label: t("logs.all", "All") },
              { value: "error", label: t("logs.error", "Errors") },
              { value: "warn", label: t("logs.warn", "Warnings") },
              { value: "info", label: t("logs.info", "Information") },
              { value: "debug", label: t("logs.debug", "Debug") },
            ]}
          />
        </div>
        <form onSubmit={submit} className="flex flex-[1_1_240px] gap-2">
          <InputBox
            type="search"
            aria-label={t("logs.filter", "Filter the logs")}
            placeholder={t("logs.filter_placeholder", "Filter by text")}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <IconAction
            action="applyFilter"
            variant="outline"
            label={t("logs.apply", "Filter")}
            type="submit"
          />
        </form>
      </div>
      <Lines level={level} q={q} />
    </div>
  );
};
