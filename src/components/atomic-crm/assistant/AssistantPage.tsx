import { BrainCircuit } from "lucide-react";
import { useTranslate } from "ra-core";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { PageShell } from "../layout/PageShell";
import { EmptyState } from "../misc/EmptyState";
import { IconAction, IconActionLink } from "../misc/IconAction";
import { RowsSkeleton, ScreenHeader, Tile } from "../settings/Tile";
import { assistantTaskErrorText } from "./assistantTaskErrors";
import {
  createAssistantTasksApi,
  type AssistantTask,
  type AssistantTasksApi,
} from "./assistantTasksApi";

const defaultApi = createAssistantTasksApi();
const POLL_MS = 2000;
const MAX_CHARS = 4000;

const KNOWN_TOOLS = new Set([
  "search_everything",
  "contact_overview",
  "daily_brief",
  "schedule_follow_up",
]);
const VERBS = new Set(["list", "get", "create", "update", "delete"]);

/** Key of the French label of a tool; raw tool names are never shown. */
const toolLabelKey = (name: string): string => {
  if (KNOWN_TOOLS.has(name)) return `tool.${name}`;
  const verb = name.split("_")[0];
  return VERBS.has(verb) ? `tool.${verb}` : "tool.other";
};

const TaskCard = ({
  task,
  t,
}: {
  task: AssistantTask;
  t: (key: string, args?: object) => string;
}) => {
  const steps = task.trace?.steps ?? [];
  return (
    <Tile data-testid="assistant-task" className="flex flex-col gap-3">
      <p className="font-medium break-words">{task.task}</p>
      <p role="status" className="text-sm text-muted-foreground">
        {t(`status.${task.status}`)}
      </p>
      {steps.length > 0 && (
        <ol aria-label={t("steps")} className="flex flex-col gap-1 text-sm">
          {steps.map((s, i) => {
            const name = t(toolLabelKey(s.name));
            return (
              <li key={i} data-testid="assistant-step" className="break-words">
                {s.kind === "refused"
                  ? t("step_refused", { name })
                  : s.isError
                    ? t("step_error", { name })
                    : t("step_tool", { name })}
              </li>
            );
          })}
        </ol>
      )}
      {task.answer && <p className="break-words">{task.answer}</p>}
      {task.status === "failed" && (
        <p role="alert" className="text-sm text-destructive">
          {assistantTaskErrorText(task.error, t)}
        </p>
      )}
      {task.heldActions.length > 0 && (
        <ul className="flex flex-col gap-1">
          {task.heldActions.map((id) => (
            <li key={id} className="flex min-h-11 items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">{t("held", { id })}</span>
              <IconActionLink
                action="open"
                label={t("open_approval", { id })}
                to="/approvals"
              />
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
};

/** Assistant panel: ask a question, follow its steps, open the held actions. */
export const AssistantPage = ({
  api = defaultApi,
}: {
  api?: AssistantTasksApi;
}) => {
  const translate = useTranslate();
  const t = useCallback(
    (key: string, args: object = {}) => translate(`crm.assistant.${key}`, args),
    [translate],
  );
  const [tasks, setTasks] = useState<AssistantTask[]>();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const load = useCallback(async () => {
    try {
      setTasks(await api.list());
    } catch {
      setProblem("error.generic");
    }
  }, [api]);

  useEffect(() => {
    void load();
    void api.isEnabled().then(setEnabled);
  }, [api, load]);

  const open = tasks?.some(
    (x) => x.status === "queued" || x.status === "running",
  );
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => void load(), POLL_MS);
    return () => clearTimeout(timer);
  }, [open, tasks, load]);

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    if (text.trim() === "" || busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const created = await api.ask(text.trim());
      setText("");
      setTasks((list) => [created, ...(list ?? [])]);
    } catch (e) {
      const message = (e as { message?: string }).message;
      if (message === "The assistant is disabled.") setEnabled(false);
      const key = assistantTaskErrorText(message, t);
      setProblem(key);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell>
      <ScreenHeader title={t("title")} subtitle={t("subtitle")} />
      {enabled === false ? (
        <EmptyState
          icon={BrainCircuit}
          title={t("disabled_title")}
          hint={t("disabled_hint")}
        />
      ) : (
        <form onSubmit={(e) => void ask(e)} className="flex items-end gap-2">
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-[13px] font-medium">
            {t("question")}
            <textarea
              value={text}
              maxLength={MAX_CHARS}
              rows={3}
              onChange={(e) => setText(e.target.value)}
              className="min-h-11 w-full rounded-md border bg-background p-3 text-base"
            />
          </label>
          <IconAction
            action="send"
            variant="default"
            type="submit"
            label={t("ask")}
            disabled={busy || text.trim() === ""}
          />
        </form>
      )}
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      {tasks === undefined && (
        <RowsSkeleton label={translate("crm.errors.loading")} />
      )}
      {tasks?.length === 0 && enabled !== false && (
        <EmptyState icon={BrainCircuit} title={t("empty")} />
      )}
      <div className="flex flex-col gap-3">
        {tasks?.map((x) => (
          <TaskCard key={x.id} task={x} t={t} />
        ))}
      </div>
    </PageShell>
  );
};
