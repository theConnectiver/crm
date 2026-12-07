import { Bot, KeySquare } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState, type FormEvent } from "react";

import { DrawerTitle } from "@/components/ui/drawer";
import { InputControl } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";

import { useLongDate } from "../phones/useLongDate";
import {
  LIMITABLE_EXCLUDED,
  type AccessInfo,
  type AiAccessApi,
  type ApiKey,
  type KeyScope,
  type NewKey,
} from "./aiAccessApi";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { FormDrawer } from "../misc/FormDrawer";
import { IconAction } from "../misc/IconAction";
import { IconChip, RowsSkeleton } from "../settings/Tile";

type Props = {
  api: AiAccessApi;
  info: AccessInfo | undefined;
  keys: ApiKey[] | undefined;
  /** Runs a server call, then reloads the lists; false when it failed. */
  act: (work: () => Promise<void>) => Promise<boolean>;
  /** Set when the first load of the address or the keys failed. */
  loadFailure?: { error: unknown };
  onRetry: () => void;
};

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

const SHEET_HEADER =
  "box-content h-14 shrink-0 flex items-center pl-4 pr-13 border-b";

/**
 * API address, key creation (in a sheet) and the active keys. The secret lives
 * in this component's state only (`fresh`): it is never logged, never written
 * to storage, the URL or the query cache, and closing the sheet drops it.
 */
export const KeysPanel = ({
  api,
  info,
  keys,
  act,
  loadFailure,
  onRetry,
}: Props) => {
  const translate = useTranslate();
  const t = (key: string, args: object = {}) =>
    translate(`crm.ai_access.${key}`, args);
  const formatDate = useLongDate();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<KeyScope>("read");
  const [limited, setLimited] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [fresh, setFresh] = useState<NewKey>();
  const [copied, setCopied] = useState<"url" | "secret" | "failed">();
  const [creating, setCreating] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);

  const offered = (info?.domains ?? []).filter(
    (d) => !LIMITABLE_EXCLUDED.includes(d),
  );
  const canCreate =
    name.trim() !== "" && (!limited || chosen.length > 0) && !creating;

  const changeSheet = (open: boolean) => {
    setSheetOpen(open);
    if (open) return;
    // Closing the sheet is the only way the secret goes away: reset everything.
    setFresh(undefined);
    setCopied(undefined);
    setName("");
    setScope("read");
    setLimited(false);
    setChosen([]);
    setCreateFailed(false);
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!canCreate) return;
    setCreating(true);
    setCreateFailed(false);
    const ok = await act(async () => {
      setFresh(
        await api.create({
          name: name.trim(),
          scope,
          ...(limited ? { domains: chosen } : {}),
        }),
      );
      setCopied(undefined);
    });
    setCreating(false);
    setCreateFailed(!ok);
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

  if (loadFailure) {
    return <ErrorState error={loadFailure.error} onRetry={onRetry} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold">{t("api_address")}</span>
        {info?.apiUrl ? (
          <>
            <span className="font-mono text-[12.5px] break-all">
              {info.apiUrl}
            </span>
            <IconAction
              action={copied === "url" ? "copied" : "copy"}
              variant="outline"
              label={copied === "url" ? t("copied") : t("copy")}
              type="button"
              onClick={async () =>
                setCopied((await copyText(info.apiUrl!)) ? "url" : "failed")
              }
            />
          </>
        ) : (
          info && (
            <span className="text-sm text-muted-foreground">
              {t("api_address_missing")}
            </span>
          )
        )}
      </div>

      <section aria-labelledby="active-keys" className="border-t pt-5">
        <div className="flex items-center justify-between gap-3">
          <h2
            id="active-keys"
            className="text-lg font-semibold tracking-[-0.01em]"
          >
            {t("active_keys")}
          </h2>
          {active?.length !== 0 && (
            <IconAction
              action="add"
              variant="default"
              label={t("new_key")}
              type="button"
              onClick={() => setSheetOpen(true)}
            />
          )}
        </div>
        {active === undefined && (
          <RowsSkeleton label={translate("crm.errors.loading")} />
        )}
        {active?.length === 0 && (
          <EmptyState
            icon={Bot}
            title={t("no_keys")}
            action={{
              action: "add",
              label: t("new_key"),
              onClick: () => setSheetOpen(true),
            }}
          />
        )}
        <ul className="mt-1">
          {active?.map((key) => (
            <li
              key={key.id}
              className="flex items-center gap-3 border-b border-border/60 py-3 last:border-b-0"
            >
              <IconChip icon={KeySquare} />
              <div className="flex flex-col min-w-0 grow">
                <strong className="font-medium break-words">{key.name}</strong>
                <span className="text-xs text-muted-foreground">
                  {rights(key)}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("created_on", { date: formatDate(key.created_at) })}
                </span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span
                    aria-hidden="true"
                    data-slot="status-dot"
                    data-state={key.last_used_at ? "used" : "unused"}
                    className={cn(
                      "size-2 shrink-0 rounded-full",
                      key.last_used_at ? "bg-ok" : "bg-muted-foreground",
                    )}
                  />
                  {key.last_used_at
                    ? t("status_used", { date: formatDate(key.last_used_at) })
                    : t("status_unused")}
                </span>
              </div>
              <IconAction
                action="revoke"
                variant="outline"
                tone="danger"
                label={t("revoke_key", { name: key.name })}
                type="button"
                onClick={() => void act(() => api.revoke(key.id))}
              />
            </li>
          ))}
        </ul>
      </section>

      <FormDrawer open={sheetOpen} onOpenChange={changeSheet}>
        {fresh ? (
          <>
            <div className={SHEET_HEADER}>
              <DrawerTitle className="min-w-0 flex-1 truncate">
                <span className="text-xl font-semibold">
                  {t("secret_title", { name: fresh.name })}
                </span>
              </DrawerTitle>
            </div>
            <div className="flex-1 overflow-y-auto flex flex-col gap-3 p-4">
              <div className="flex items-start gap-2">
                <code
                  className="min-w-0 flex-1 font-mono text-sm break-all"
                  data-testid="key-secret"
                >
                  {fresh.token}
                </code>
                <IconAction
                  action={copied === "secret" ? "copied" : "copy"}
                  variant="outline"
                  label={copied === "secret" ? t("copied") : t("copy")}
                  type="button"
                  onClick={async () =>
                    setCopied(
                      (await copyText(fresh.token)) ? "secret" : "failed",
                    )
                  }
                />
              </div>
              {copied === "failed" && (
                <p role="alert" className="text-sm text-destructive">
                  {t("copy_failed")}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {t("secret_notice")}
              </p>
            </div>
          </>
        ) : (
          <form
            onSubmit={(event) => void create(event)}
            className="min-h-0 flex-1 flex flex-col"
          >
            <div className={SHEET_HEADER}>
              <DrawerTitle className="min-w-0 flex-1 truncate">
                <span className="text-xl font-semibold">{t("new_key")}</span>
              </DrawerTitle>
            </div>
            <div className="flex-1 overflow-y-auto scroll-pb-4 flex flex-col gap-4 p-4 pb-4!">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="key-name">{t("key_name")}</Label>
                <div
                  data-testid="key-name-field"
                  className="rounded-md border border-input outline-0 focus-within:outline-2 focus-within:outline-ring"
                >
                  <InputControl
                    id="key-name"
                    data-autofocus
                    value={name}
                    maxLength={80}
                    placeholder={t("key_placeholder")}
                    className="h-10 max-md:h-11 border-0 bg-transparent px-3 outline-0 focus-visible:outline-0"
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <span id="key-rights" className="text-xs font-semibold">
                  {t("rights")}
                </span>
                <Segmented
                  aria-labelledby="key-rights"
                  className="w-full"
                  value={scope}
                  onValueChange={(value) => setScope(value as KeyScope)}
                >
                  <SegmentedItem value="read" className="px-2">
                    {t("scope_read_hint")}
                  </SegmentedItem>
                  <SegmentedItem value="write" className="px-2">
                    {t("scope_write_hint")}
                  </SegmentedItem>
                </Segmented>
              </div>
              <div className="flex flex-col gap-1.5">
                <span id="key-reach" className="text-xs font-semibold">
                  {t("domains")}
                </span>
                <Segmented
                  aria-labelledby="key-reach"
                  className="w-full"
                  value={limited ? "some" : "all"}
                  onValueChange={(value) => setLimited(value === "some")}
                >
                  <SegmentedItem value="all" className="px-2">
                    {t("all_domains")}
                  </SegmentedItem>
                  <SegmentedItem value="some" className="px-2">
                    {t("some_domains")}
                  </SegmentedItem>
                </Segmented>
                {limited && (
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(min(160px,100%),1fr))] gap-x-4">
                    {offered.map((domain) => (
                      <label
                        key={domain}
                        className="flex items-center gap-2.5 min-h-11"
                      >
                        <input
                          type="checkbox"
                          className="size-5 shrink-0 accent-primary"
                          checked={chosen.includes(domain)}
                          onChange={() => toggleDomain(domain)}
                        />
                        <span className="font-mono text-[12.5px]">
                          {domain}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
              {createFailed && (
                <p role="alert" className="text-sm text-destructive">
                  {t("error")}
                </p>
              )}
            </div>
            <div className="mt-auto border-t flex w-full p-4">
              <IconAction
                action="add"
                variant="default"
                label={t("create")}
                type="submit"
                disabled={!canCreate}
                className="h-12 w-full max-md:h-12 max-md:w-full"
              />
            </div>
          </form>
        )}
      </FormDrawer>
    </div>
  );
};
