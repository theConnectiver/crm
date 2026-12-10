import { Route } from "lucide-react";
import { useTranslate } from "ra-core";
import { useCallback, useEffect, useState } from "react";

import { PageShell } from "../layout/PageShell";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { IconAction } from "../misc/IconAction";
import { RowsSkeleton, ScreenHeader, Tile } from "../settings/Tile";
import {
  createSequencesApi,
  type Sequence,
  type SequenceInput,
  type SequencesApi,
} from "./sequencesApi";

const defaultApi = createSequencesApi();
const field =
  "h-10 rounded-md border border-border bg-background px-2 text-sm max-md:h-11";
const blankStep = (): SequenceInput["steps"][number] => ({
  dayOffset: 0,
  kind: "task",
  text: "",
  draft: "",
});

/** The "Séquences" screen: define follow-up sequences (steps = day offset + task or mail draft). */
export const SequencesPage = ({ api = defaultApi }: { api?: SequencesApi }) => {
  const translate = useTranslate();
  const t = (key: string, args: object = {}) =>
    translate(`crm.sequences.${key}`, args);
  const [items, setItems] = useState<Sequence[]>();
  const [failure, setFailure] = useState<{ error: unknown }>();
  const [draft, setDraft] = useState<{ id?: number; input: SequenceInput }>();
  const [confirming, setConfirming] = useState<number>();
  const [saveError, setSaveError] = useState(false);

  const load = useCallback(
    () =>
      api
        .list()
        .then((list) => (setItems(list), setFailure(undefined)))
        .catch((error) => setFailure({ error })),
    [api],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const patchStep = (i: number, change: Partial<SequenceInput["steps"][0]>) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            input: {
              ...d.input,
              steps: d.input.steps.map((s, k) =>
                k === i ? { ...s, ...change } : s,
              ),
            },
          }
        : d,
    );
  const save = async () => {
    if (!draft) return;
    const steps = draft.input.steps.filter((s) => s.text.trim() !== "");
    if (draft.input.name.trim() === "" || steps.length === 0) {
      setSaveError(true);
      return;
    }
    const input = {
      name: draft.input.name,
      steps: steps.map((s) => ({
        ...s,
        draft: s.kind === "mail_draft" ? (s.draft ?? "") : null,
      })),
    };
    try {
      if (draft.id) await api.update(draft.id, input);
      else await api.create(input);
      setDraft(undefined);
      setSaveError(false);
      await load();
    } catch {
      setSaveError(true);
    }
  };
  const remove = async (id: number) => {
    await api.remove(id);
    setConfirming(undefined);
    await load();
  };

  return (
    <PageShell className="flex flex-col gap-6 py-4 md:py-6">
      <ScreenHeader
        title={translate("crm.shell.items.sequences")}
        subtitle={t("subtitle")}
      />
      <Tile className="flex flex-col gap-3 max-md:[&_button]:min-h-[44px] max-md:[&_button]:min-w-[44px]">
        <div className="flex justify-end">
          <IconAction
            action="add"
            label={t("new")}
            onClick={() => {
              setSaveError(false);
              setDraft({ input: { name: "", steps: [blankStep()] } });
            }}
          />
        </div>
        {failure ? (
          <ErrorState error={failure.error} onRetry={() => void load()} />
        ) : (
          <>
            {items === undefined && (
              <RowsSkeleton label={translate("crm.errors.loading")} />
            )}
            {items?.length === 0 && !draft && (
              <EmptyState
                icon={Route}
                title={t("empty")}
                hint={t("empty_hint")}
              />
            )}
            <ul className="flex flex-col gap-2">
              {items?.map((s) => (
                <li
                  key={s.id}
                  data-testid="sequence-row"
                  className="flex flex-col gap-2 rounded-md border border-border px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 break-words">
                      <strong>{s.name}</strong>
                      {" · "}
                      {t("step_count", { smart_count: s.steps.length })}
                    </span>
                    <span className="flex shrink-0">
                      <IconAction
                        action="edit"
                        label={t("edit")}
                        onClick={() => {
                          setSaveError(false);
                          setDraft({
                            id: s.id,
                            input: {
                              name: s.name,
                              steps: s.steps.map((x) => ({
                                ...x,
                                draft: x.draft ?? "",
                              })),
                            },
                          });
                        }}
                      />
                      <IconAction
                        action="trash"
                        tone="destructive"
                        label={t("delete")}
                        onClick={() => setConfirming(s.id)}
                      />
                    </span>
                  </div>
                  <ol className="list-inside list-decimal text-sm text-muted-foreground">
                    {s.steps.map((x, i) => (
                      <li key={i}>
                        {t("step_summary", {
                          days: x.dayOffset,
                          kind: t(`kinds.${x.kind}`),
                          text: x.text,
                        })}
                      </li>
                    ))}
                  </ol>
                  {confirming === s.id && (
                    <div
                      role="alertdialog"
                      aria-label={t("delete_confirm_title")}
                      className="flex items-center justify-between gap-2 rounded-md bg-muted p-2 text-sm"
                    >
                      <span>{t("delete_confirm", { name: s.name })}</span>
                      <span className="flex shrink-0">
                        <IconAction
                          action="cancel"
                          label={t("cancel")}
                          onClick={() => setConfirming(undefined)}
                        />
                        <IconAction
                          action="confirm"
                          tone="destructive"
                          label={t("delete_confirm_action")}
                          onClick={() => void remove(s.id)}
                        />
                      </span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
        {draft && (
          <form
            aria-label={draft.id ? t("edit") : t("new")}
            className="flex flex-col gap-3 rounded-md border border-border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label className="flex flex-col gap-1 text-xs">
              {t("fields.name")}
              <input
                className={field}
                value={draft.input.name}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    input: { ...draft.input, name: e.target.value },
                  })
                }
              />
            </label>
            {draft.input.steps.map((s, i) => (
              <div
                key={i}
                data-testid="sequence-step"
                className="flex flex-wrap items-end gap-2"
              >
                <label className="flex w-24 flex-col gap-1 text-xs">
                  {t("fields.day_offset")}
                  <input
                    type="number"
                    min={0}
                    max={365}
                    className={field}
                    value={s.dayOffset}
                    onChange={(e) =>
                      patchStep(i, { dayOffset: Number(e.target.value) })
                    }
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  {t("fields.kind")}
                  <select
                    className={field}
                    value={s.kind}
                    onChange={(e) =>
                      patchStep(i, {
                        kind: e.target.value as "task" | "mail_draft",
                      })
                    }
                  >
                    <option value="task">{t("kinds.task")}</option>
                    <option value="mail_draft">{t("kinds.mail_draft")}</option>
                  </select>
                </label>
                <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs">
                  {t("fields.text")}
                  <input
                    className={field}
                    value={s.text}
                    onChange={(e) => patchStep(i, { text: e.target.value })}
                  />
                </label>
                {s.kind === "mail_draft" && (
                  <label className="flex w-full flex-col gap-1 text-xs">
                    {t("fields.draft")}
                    <textarea
                      className="min-h-20 rounded-md border border-border bg-background p-2 text-sm"
                      value={s.draft ?? ""}
                      onChange={(e) => patchStep(i, { draft: e.target.value })}
                    />
                  </label>
                )}
                <IconAction
                  action="remove"
                  label={t("remove_step")}
                  disabled={draft.input.steps.length === 1}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      input: {
                        ...draft.input,
                        steps: draft.input.steps.filter((_, k) => k !== i),
                      },
                    })
                  }
                />
              </div>
            ))}
            {saveError && (
              <p role="alert" className="text-sm text-destructive">
                {t("save_error")}
              </p>
            )}
            <div className="flex items-center justify-between">
              <IconAction
                action="add"
                label={t("add_step")}
                onClick={() =>
                  setDraft({
                    ...draft,
                    input: {
                      ...draft.input,
                      steps: [...draft.input.steps, blankStep()],
                    },
                  })
                }
              />
              <span className="flex gap-1">
                <IconAction
                  action="cancel"
                  label={t("cancel")}
                  onClick={() => setDraft(undefined)}
                />
                <IconAction action="confirm" type="submit" label={t("save")} />
              </span>
            </div>
          </form>
        )}
      </Tile>
    </PageShell>
  );
};
SequencesPage.path = "/sequences";
