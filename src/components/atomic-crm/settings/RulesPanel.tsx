import { ConfirmDeleteAction } from "../misc/ConfirmDeleteAction";
import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { LoadingState } from "../misc/LoadingState";

import {
  AccountSelect,
  NativeSelect,
  SaveStatus,
  TextField,
  TextArea,
} from "./common";
import { useT } from "./text";
import type {
  Filter,
  SettingsAccount,
  SettingsApi,
  SettingsMailbox,
} from "./settingsApi";
import {
  ACTIONS,
  actionNeedsValue,
  buildSieve,
  emptyRule,
  FIELDS,
  isRuleComplete,
  MODES,
  operatorsFor,
  parseRule,
  type Rule,
  type RuleCondition,
  type RuleField,
} from "./sieveRule";
import { IconAction } from "../misc/IconAction";

type Props = {
  api: SettingsApi;
  accounts: SettingsAccount[];
  accountId: string;
  onAccount: (accountId: string) => void;
};

/** What the editor holds: a rule built by the form, or a script written elsewhere (raw text). */
type Draft = { id?: string; name: string; rule: Rule; raw: string | null };

const newDraft = (): Draft => ({ name: "", rule: emptyRule(), raw: null });

/**
 * Mail rules, one Sieve script each. The server keeps one ACTIVE script per
 * mailbox and no order between scripts, so there is nothing to reorder:
 * turning a rule on turns the other one off.
 */
/** Three rule rows. */
const RULES_LOADING_HEIGHT = 168;

export const RulesPanel = ({ api, accounts, accountId, onAccount }: Props) => {
  const t = useT();
  const [filters, setFilters] = useState<Filter[]>();
  const [mailboxes, setMailboxes] = useState<SettingsMailbox[]>([]);
  const [draft, setDraft] = useState<Draft>();
  const [state, setState] = useState("idle");
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  const reload = useCallback(
    async () => setFilters(await api.filters(accountId)),
    [api, accountId],
  );

  useEffect(() => {
    let live = true;
    setFilters(undefined);
    setDraft(undefined);
    setState("idle");
    setLoadError(null);
    Promise.all([api.filters(accountId), api.mailboxes(accountId)])
      .then(([list, boxes]) => {
        if (!live) return;
        setFilters(list);
        setMailboxes(boxes);
      })
      .catch((error) => live && setLoadError(error ?? new Error("failed")));
    return () => {
      live = false;
    };
  }, [api, accountId, attempt]);

  const guard = async (work: () => Promise<void>, done = "saved") => {
    try {
      await work();
      setState(done);
    } catch {
      setState("failed");
    }
  };

  const open = (filter: Filter) =>
    guard(async () => {
      const detail = await api.filter(accountId, filter.id);
      const rule = parseRule(detail.content);
      setDraft({
        id: filter.id,
        name: detail.name,
        rule: rule ?? emptyRule(),
        raw: rule ? null : detail.content,
      });
    }, "idle");

  const toggle = (filter: Filter) =>
    guard(async () => {
      await api.setFilterActive(accountId, filter.id, !filter.isActive);
      await reload();
    });

  const remove = (filter: Filter) =>
    guard(async () => {
      await api.deleteFilter(accountId, filter.id);
      setDraft((d) => (d?.id === filter.id ? undefined : d));
      await reload();
    });

  const script = draft ? (draft.raw ?? buildSieve(draft.rule)) : "";
  const complete = draft
    ? draft.name.trim() !== "" &&
      (draft.raw !== null
        ? draft.raw.trim() !== ""
        : isRuleComplete(draft.rule))
    : false;

  const save = () =>
    guard(async () => {
      if (!draft) return;
      const input = { name: draft.name.trim(), content: script };
      if (draft.id) {
        await api.updateFilter(accountId, draft.id, input);
      } else {
        const created = await api.createFilter(accountId, {
          ...input,
          // Only one script runs: a new rule starts on when no other one is.
          isActive: !(filters ?? []).some((f) => f.isActive),
        });
        setDraft({ ...draft, id: created.id });
      }
      await reload();
    });

  const change = (patch: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setState("idle");
  };
  const changeRule = (patch: Partial<Rule>) =>
    draft && change({ rule: { ...draft.rule, ...patch } });
  const changeCondition = (index: number, patch: Partial<RuleCondition>) =>
    draft &&
    changeRule({
      conditions: draft.rule.conditions.map((c, i) =>
        i === index ? { ...c, ...patch } : c,
      ),
    });
  const changeField = (index: number, field: RuleField) =>
    changeCondition(index, { field, operator: operatorsFor(field)[0] });

  return (
    <div className="flex flex-col gap-4">
      <div className="max-w-[620px]">
        <AccountSelect
          accounts={accounts}
          value={accountId}
          onChange={onAccount}
        />
      </div>
      <div className="flex flex-wrap items-start gap-8">
        <div className="flex min-w-0 grow basis-72 flex-col">
          <div className="flex items-center justify-between gap-3 pb-2.5">
            <h2 className="text-base font-semibold">{t("rules.title")}</h2>
            <IconAction
              action="add"
              variant="outline"
              label={t("rules.new")}
              type="button"
              onClick={() => {
                setDraft(newDraft());
                setState("idle");
              }}
            />
          </div>
          <p className="pb-2 text-xs text-muted-foreground">
            {t("rules.one_active")}
          </p>
          <ul className="border-t">
            {filters?.map((filter) => (
              <li
                key={filter.id}
                className="flex items-center gap-1 border-b py-1"
              >
                <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-primary"
                    checked={filter.isActive}
                    aria-label={t("rules.activate", { name: filter.name })}
                    onChange={() => void toggle(filter)}
                  />
                </label>
                <button
                  type="button"
                  className="flex min-h-11 min-w-0 grow flex-col items-start justify-center rounded-md px-2 py-1 text-left text-[13px] outline-0 focus-visible:outline-2 focus-visible:outline-ring"
                  style={{ fontWeight: filter.id === draft?.id ? 600 : 500 }}
                  onClick={() => void open(filter)}
                >
                  <span className="break-words">{filter.name}</span>
                  {filter.isActive && (
                    <Badge variant="ok" className="mt-0.5">
                      {t("rules.active")}
                    </Badge>
                  )}
                </button>
                <ConfirmDeleteAction
                  variant="outline"
                  tone="danger"
                  label={t("rules.delete_named", { name: filter.name })}
                  onConfirm={() => void remove(filter)}
                />
              </li>
            ))}
          </ul>
          {loadError ? (
            <ErrorState
              error={loadError}
              onRetry={() => setAttempt((n) => n + 1)}
            />
          ) : filters === undefined ? (
            <LoadingState height={RULES_LOADING_HEIGHT} />
          ) : null}
          {filters?.length === 0 && (
            <EmptyState
              className="items-start px-0 py-3 text-left"
              title={t("rules.none")}
            />
          )}
        </div>

        {draft && (
          <form
            className="flex min-w-0 grow-[2] basis-96 flex-col gap-3.5"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <h2 className="text-base font-semibold">
              {draft.id ? t("rules.edit_title") : t("rules.new_title")}
            </h2>
            <label className="flex flex-col gap-1.5 text-[13px] font-medium">
              {t("rules.name")}
              <TextField
                value={draft.name}
                maxLength={128}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            {draft.raw !== null ? (
              <label className="flex flex-col gap-1.5 text-[13px] font-medium">
                {t("rules.raw_script")}
                <TextArea
                  rows={10}
                  className="font-mono text-[12.5px]"
                  value={draft.raw}
                  onChange={(e) => change({ raw: e.target.value })}
                />
              </label>
            ) : (
              <RuleForm
                rule={draft.rule}
                mailboxes={mailboxes}
                onMode={(mode) => changeRule({ mode })}
                onCondition={changeCondition}
                onField={changeField}
                onAdd={() =>
                  changeRule({
                    conditions: [
                      ...draft.rule.conditions,
                      { field: "from", operator: "contains", value: "" },
                    ],
                  })
                }
                onRemove={(index) =>
                  changeRule({
                    conditions: draft.rule.conditions.filter(
                      (_, i) => i !== index,
                    ),
                  })
                }
                onAction={(patch) => changeRule(patch)}
              />
            )}
            {draft.raw === null && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-semibold">
                  {t("rules.script")}
                </span>
                <pre className="m-0 overflow-x-auto whitespace-pre-wrap break-words border-y py-3 font-mono text-[12.5px] leading-relaxed">
                  {script.split("\n").slice(1).join("\n")}
                </pre>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <IconAction
                action="save"
                variant="default"
                label={t("rules.save")}
                type="submit"
                disabled={!complete}
              />
              <SaveStatus state={state} />
            </div>
          </form>
        )}
      </div>
      {!draft && <SaveStatus state={state} />}
    </div>
  );
};

type RuleFormProps = {
  rule: Rule;
  mailboxes: SettingsMailbox[];
  onMode: (mode: Rule["mode"]) => void;
  onCondition: (index: number, patch: Partial<RuleCondition>) => void;
  onField: (index: number, field: RuleField) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onAction: (patch: Partial<Rule>) => void;
};

const RuleForm = ({
  rule,
  mailboxes,
  onMode,
  onCondition,
  onField,
  onAdd,
  onRemove,
  onAction,
}: RuleFormProps) => {
  const t = useT();
  const valueLabel = t(`rules.action_value.${rule.action}`);
  return (
    <>
      <fieldset className="flex flex-col">
        <legend className="text-[13px] font-semibold">{t("rules.when")}</legend>
        <div className="flex flex-wrap gap-4">
          {MODES.map((mode) => (
            <label
              key={mode}
              className="flex min-h-11 cursor-pointer items-center gap-2.5"
            >
              <input
                type="radio"
                name="rule-mode"
                className="size-5 shrink-0 accent-primary"
                checked={rule.mode === mode}
                onChange={() => onMode(mode)}
              />
              <span>{t(`rules.mode.${mode}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {rule.conditions.map((condition, index) => (
        <div key={index} className="flex flex-wrap items-end gap-2">
          <label className="flex grow basis-36 flex-col gap-1.5 text-[13px] font-medium">
            {t("rules.field")}
            <NativeSelect
              value={condition.field}
              onChange={(e) => onField(index, e.target.value as RuleField)}
            >
              {FIELDS.map((f) => (
                <option key={f} value={f}>
                  {t(`rules.fields.${f}`)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="flex grow basis-36 flex-col gap-1.5 text-[13px] font-medium">
            {t("rules.operator")}
            <NativeSelect
              value={condition.operator}
              onChange={(e) =>
                onCondition(index, {
                  operator: e.target.value as RuleCondition["operator"],
                })
              }
            >
              {operatorsFor(condition.field).map((o) => (
                <option key={o} value={o}>
                  {t(`rules.operators.${o}`)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="flex grow-[2] basis-44 flex-col gap-1.5 text-[13px] font-medium">
            {t("rules.value")}
            <TextField
              value={condition.value}
              onChange={(e) => onCondition(index, { value: e.target.value })}
            />
          </label>
          {rule.conditions.length > 1 && (
            <IconAction
              action="remove"
              label={t("rules.remove_condition")}
              type="button"
              onClick={() => onRemove(index)}
            />
          )}
        </div>
      ))}
      <div>
        <IconAction
          action="add"
          variant="outline"
          label={t("rules.add_condition")}
          type="button"
          onClick={onAdd}
        />
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex grow basis-56 flex-col gap-1.5 text-[13px] font-medium">
          {t("rules.then")}
          <NativeSelect
            value={rule.action}
            onChange={(e) =>
              onAction({
                action: e.target.value as Rule["action"],
                actionValue: "",
              })
            }
          >
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {t(`rules.actions.${a}`)}
              </option>
            ))}
          </NativeSelect>
        </label>
        {actionNeedsValue(rule.action) && (
          <label className="flex grow basis-56 flex-col gap-1.5 text-[13px] font-medium">
            {valueLabel}
            {rule.action === "fileinto" ? (
              <NativeSelect
                value={rule.actionValue}
                onChange={(e) => onAction({ actionValue: e.target.value })}
              >
                <option value="" />
                {mailboxes.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <TextField
                value={rule.actionValue}
                onChange={(e) => onAction({ actionValue: e.target.value })}
              />
            )}
          </label>
        )}
      </div>
    </>
  );
};
