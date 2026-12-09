import { useEffect, useState } from "react";

import { Switch } from "@/components/ui/switch";

import { IconAction } from "../misc/IconAction";
import {
  ASSISTANT_SCOPES,
  type AssistantApi,
  type AssistantConfig,
  type AssistantScope,
  type AssistantTestResult,
} from "./assistantApi";
import { SaveStatus, TextField } from "./common";
import { assistantErrorText } from "./assistantErrors";
import { useT } from "./text";

const ROW =
  "flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md outline-0 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring";

/** Réglages (super-administrateur): connection of the local assistant. The key is write-only. */
export const AssistantPanel = ({ api }: { api: AssistantApi }) => {
  const t = useT();
  const [config, setConfig] = useState<AssistantConfig>();
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [scopes, setScopes] = useState<AssistantScope[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [state, setState] = useState("idle");
  const [check, setCheck] = useState<AssistantTestResult | "busy" | "failed">();

  const load = (c: AssistantConfig) => {
    setConfig(c);
    setUrl(c.endpointUrl ?? "");
    setKey("");
    setClearKey(false);
    setScopes(c.allowedScopes);
    setEnabled(c.enabled);
  };

  useEffect(() => {
    let live = true;
    api
      .get()
      .then((c) => live && load(c))
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
  }, [api]);

  const save = async () => {
    try {
      load(
        await api.save({
          endpointUrl: url.trim() === "" ? null : url.trim(),
          ...(key !== "" ? { apiKey: key } : {}),
          clearKey,
          allowedScopes: scopes,
          enabled,
        }),
      );
      setState("saved");
    } catch {
      setState("failed");
    }
  };

  const runTest = async () => {
    setCheck("busy");
    try {
      setCheck(await api.test());
    } catch {
      setCheck("failed");
    }
  };

  const toggle = (scope: AssistantScope, on: boolean) =>
    setScopes((list) =>
      on ? [...list, scope] : list.filter((s) => s !== scope),
    );

  return (
    <div className="flex max-w-[620px] flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t("assistant.note")}</p>
      <label className={ROW}>
        <span>{t("assistant.enabled")}</span>
        <Switch
          checked={enabled}
          disabled={!config}
          onCheckedChange={setEnabled}
          aria-label={t("assistant.enabled")}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        {t("assistant.endpoint")}
        <TextField
          type="url"
          inputMode="url"
          disabled={!config}
          value={url}
          maxLength={2048}
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        {t("assistant.key")}
        <TextField
          type="password"
          autoComplete="off"
          disabled={!config || clearKey}
          value={key}
          maxLength={512}
          placeholder={config?.keySet ? "••••••••" : ""}
          onChange={(e) => setKey(e.target.value)}
        />
      </label>
      <p className="text-[13px] text-muted-foreground">
        {config?.keySet
          ? t("assistant.key_set_yes")
          : t("assistant.key_set_no")}
      </p>
      {config?.keySet && (
        <label className={ROW}>
          <span>{t("assistant.clear_key")}</span>
          <Switch
            checked={clearKey}
            onCheckedChange={setClearKey}
            aria-label={t("assistant.clear_key")}
          />
        </label>
      )}
      <fieldset className="flex flex-col gap-0.5">
        <legend className="mb-1 text-[13px] font-semibold">
          {t("assistant.scopes")}
        </legend>
        <p className="mb-1 text-[13px] text-muted-foreground">
          {t("assistant.no_mail")}
        </p>
        {ASSISTANT_SCOPES.map((scope) => (
          <label key={scope} className={ROW}>
            <span>{t(`assistant.scope.${scope}`)}</span>
            <input
              type="checkbox"
              className="size-5"
              disabled={!config}
              checked={scopes.includes(scope)}
              onChange={(e) => toggle(scope, e.target.checked)}
            />
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <IconAction
          action="save"
          variant="default"
          label={t("save")}
          type="button"
          onClick={() => void save()}
          disabled={!config}
        />
        <IconAction
          action="testConnection"
          variant="outline"
          label={t("assistant.test")}
          type="button"
          disabled={!config || check === "busy"}
          onClick={() => void runTest()}
        />
        <SaveStatus state={state} />
      </div>
      <p className="text-[13px] text-muted-foreground">
        {t("assistant.test_hint")}
      </p>
      {check && check !== "busy" && (
        <p role="status" aria-live="polite" className="text-sm">
          {check !== "failed" && check.ok
            ? t("assistant.test_ok")
            : t("assistant.test_error", {
                reason:
                  check === "failed"
                    ? t("failed")
                    : assistantErrorText(check.error, t),
              })}
        </p>
      )}
    </div>
  );
};
