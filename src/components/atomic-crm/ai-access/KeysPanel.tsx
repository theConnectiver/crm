import { Check, Copy, Plus, Trash2 } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { InputControl } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { useLongDate } from "../phones/useLongDate";
import {
  LIMITABLE_EXCLUDED,
  type AccessInfo,
  type AiAccessApi,
  type ApiKey,
  type KeyScope,
  type NewKey,
} from "./aiAccessApi";

type Props = {
  api: AiAccessApi;
  info: AccessInfo | undefined;
  keys: ApiKey[] | undefined;
  /** Runs a server call, then reloads the lists; false when it failed. */
  act: (work: () => Promise<void>) => Promise<boolean>;
};

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

/**
 * API address, key creation and the active keys. The secret lives in this
 * component's state only: leaving the screen or revoking the key drops it.
 */
export const KeysPanel = ({ api, info, keys, act }: Props) => {
  const translate = useTranslate();
  const t = (key: string, args: object = {}) =>
    translate(`crm.ai_access.${key}`, args);
  const formatDate = useLongDate();

  const [name, setName] = useState("");
  const [scope, setScope] = useState<KeyScope>("read");
  const [limited, setLimited] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [fresh, setFresh] = useState<NewKey>();
  const [copied, setCopied] = useState<"url" | "secret" | "failed">();

  const offered = (info?.domains ?? []).filter(
    (d) => !LIMITABLE_EXCLUDED.includes(d),
  );
  const canCreate = name.trim() !== "" && (!limited || chosen.length > 0);

  const create = (event: FormEvent) => {
    event.preventDefault();
    if (!canCreate) return;
    void act(async () => {
      setFresh(
        await api.create({
          name: name.trim(),
          scope,
          ...(limited ? { domains: chosen } : {}),
        }),
      );
      setCopied(undefined);
      setName("");
      setLimited(false);
      setChosen([]);
    });
  };

  const toggleDomain = (domain: string) =>
    setChosen((list) =>
      list.includes(domain)
        ? list.filter((d) => d !== domain)
        : [...list, domain],
    );

  const active = keys?.filter((k) => k.revoked_at === null);

  const rights = (key: ApiKey) =>
    [
      t(key.scope === "write" ? "scope_write" : "scope_read"),
      key.domains === null ? t("all_domains") : key.domains.join(", "),
    ].join(" · ");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold">{t("api_address")}</span>
        {info?.apiUrl ? (
          <>
            <span className="font-mono text-[12.5px] break-all">
              {info.apiUrl}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={async () =>
                setCopied((await copyText(info.apiUrl!)) ? "url" : "failed")
              }
            >
              {copied === "url" ? <Check /> : <Copy />}
              {copied === "url" ? t("copied") : t("copy")}
            </Button>
          </>
        ) : (
          info && (
            <span className="text-sm text-muted-foreground">
              {t("api_address_missing")}
            </span>
          )
        )}
      </div>

      <form onSubmit={create} className="flex flex-col gap-3.5 max-w-[620px]">
        <h2 className="text-base font-semibold">{t("new_key")}</h2>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="key-name">{t("key_name")}</Label>
          <div
            data-testid="key-name-field"
            className="rounded-md border border-input outline-0 focus-within:outline-2 focus-within:outline-ring"
          >
            <InputControl
              id="key-name"
              value={name}
              maxLength={80}
              placeholder={t("key_placeholder")}
              className="h-10 border-0 bg-transparent px-3 outline-0 focus-visible:outline-0"
              onChange={(e) => setName(e.target.value)}
            />
          </div>
        </div>
        <fieldset className="flex flex-col">
          <legend className="text-xs font-semibold">{t("rights")}</legend>
          {(["read", "write"] as const).map((value) => (
            <label key={value} className="flex items-center gap-2.5 min-h-11">
              <input
                type="radio"
                name="scope"
                className="size-5 accent-primary"
                checked={scope === value}
                onChange={() => setScope(value)}
              />
              {t(value === "write" ? "scope_write_hint" : "scope_read_hint")}
            </label>
          ))}
        </fieldset>
        <fieldset className="flex flex-col">
          <legend className="text-xs font-semibold">{t("domains")}</legend>
          <label className="flex items-center gap-2.5 min-h-11">
            <input
              type="radio"
              name="reach"
              className="size-5 accent-primary"
              checked={!limited}
              onChange={() => setLimited(false)}
            />
            {t("all_domains")}
          </label>
          <label className="flex items-center gap-2.5 min-h-11">
            <input
              type="radio"
              name="reach"
              className="size-5 accent-primary"
              checked={limited}
              onChange={() => setLimited(true)}
            />
            {t("some_domains")}
          </label>
          {limited && (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(160px,100%),1fr))] gap-x-4">
              {offered.map((domain) => (
                <label
                  key={domain}
                  className="flex items-center gap-2.5 min-h-11"
                >
                  <input
                    type="checkbox"
                    className="size-5 accent-primary"
                    checked={chosen.includes(domain)}
                    onChange={() => toggleDomain(domain)}
                  />
                  <span className="font-mono text-[12.5px]">{domain}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <div>
          <Button type="submit" disabled={!canCreate}>
            <Plus />
            {t("create")}
          </Button>
        </div>
      </form>

      <div role="status" aria-live="polite">
        {fresh && (
          <section className="flex flex-col gap-2 border-t pt-5">
            <h2 className="text-base font-semibold">
              {t("secret_title", { name: fresh.name })}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <code
                className="font-mono text-sm break-all"
                data-testid="key-secret"
              >
                {fresh.token}
              </code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () =>
                  setCopied((await copyText(fresh.token)) ? "secret" : "failed")
                }
              >
                {copied === "secret" ? <Check /> : <Copy />}
                {copied === "secret" ? t("copied") : t("copy")}
              </Button>
            </div>
            {copied === "failed" && (
              <p role="alert" className="text-sm text-destructive">
                {t("copy_failed")}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {t("secret_notice")}
            </p>
          </section>
        )}
      </div>

      <section aria-labelledby="active-keys" className="border-t pt-5">
        <h2 id="active-keys" className="text-base font-semibold">
          {t("active_keys")}
        </h2>
        {active?.length === 0 && <EmptyState>{t("no_keys")}</EmptyState>}
        <ul className="mt-1">
          {active?.map((key) => (
            <li
              key={key.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3 border-b"
            >
              <div className="flex flex-col min-w-0 grow basis-72">
                <strong className="font-medium break-words">{key.name}</strong>
                <span className="text-xs text-muted-foreground">
                  {rights(key)}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("created_on", { date: formatDate(key.created_at) })}
                  {" · "}
                  {key.last_used_at
                    ? t("last_used", { date: formatDate(key.last_used_at) })
                    : t("never_used")}
                </span>
              </div>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                aria-label={t("revoke_key", { name: key.name })}
                onClick={() =>
                  void act(async () => {
                    await api.revoke(key.id);
                    setFresh((f) => (f?.id === key.id ? undefined : f));
                  })
                }
              >
                <Trash2 />
                {t("revoke")}
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};
