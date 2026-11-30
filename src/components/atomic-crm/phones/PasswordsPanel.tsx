import { Check, Copy, Plus, Trash2 } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import type { Device, NewDevice, PhoneAccount, PhonesApi } from "./phonesApi";
import { useLongDate } from "./useLongDate";

type Props = {
  api: PhonesApi;
  account: PhoneAccount | undefined;
  devices: Device[] | undefined;
  /** Runs a server call, then reloads the list; false when it failed. */
  act: (work: (who: PhoneAccount) => Promise<void>) => Promise<boolean>;
};

/**
 * Create and revoke the per-device app passwords. The secret lives in this
 * component's state only: leaving the tab or revoking the device drops it, and
 * nothing is written to storage or to the console.
 */
export const PasswordsPanel = ({ api, account, devices, act }: Props) => {
  const translate = useTranslate();
  const t = (key: string, _: string, args: object = {}) =>
    translate(`crm.phones.${key}`, { _, ...args });
  const d = (key: string, _: string) => translate(`crm.devices.${key}`, { _ });
  const formatDate = useLongDate();

  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<NewDevice>();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const create = (event: FormEvent) => {
    event.preventDefault();
    const description = name.trim();
    if (description === "") return;
    void act(async (who) => {
      setFresh(await api.create(who.accountId, description));
      setCopied(false);
      setCopyFailed(false);
      setName("");
    });
  };

  const copy = async () => {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh.secret);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground max-w-[520px]">
        {t(
          "intro",
          "Create one app password per phone. You can revoke it at any time; the next sync of that phone is then refused.",
        )}
      </p>

      <form onSubmit={create} className="flex flex-col gap-3 max-w-[520px]">
        <div className="flex flex-col gap-1">
          <Label htmlFor="device-name">{t("device_name", "Device name")}</Label>
          <Input
            id="device-name"
            value={name}
            maxLength={100}
            placeholder={t("device_placeholder", "Marie's iPhone")}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div>
          <Button type="submit" disabled={name.trim() === "" || !account}>
            <Plus />
            {t("create", "Create app password")}
          </Button>
        </div>
      </form>

      <div role="status" aria-live="polite">
        {fresh && (
          <section className="flex flex-col gap-2 border-t pt-5">
            <h2 className="text-base font-semibold">
              {t("secret_title", "App password for %{device}", {
                device: fresh.description,
              })}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <code
                className="font-mono text-base break-all"
                data-testid="app-secret"
              >
                {fresh.secret}
              </code>
              <Button type="button" variant="outline" size="sm" onClick={copy}>
                {copied ? <Check /> : <Copy />}
                {copied ? t("copied", "Copied") : t("copy", "Copy")}
              </Button>
            </div>
            {copyFailed && (
              <p role="alert" className="text-sm text-destructive">
                {t(
                  "copy_failed",
                  "Copy failed. Select the password and copy it by hand.",
                )}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {t("secret_notice", "Copy it now: it will not be shown again.")}
            </p>
          </section>
        )}
      </div>

      <section aria-labelledby="passwords-list" className="border-t pt-5">
        <h2 id="passwords-list" className="text-base font-semibold">
          {d("passwords.active_title", "Active app passwords")}
        </h2>
        {devices?.length === 0 && (
          <EmptyState>{d("passwords.empty", "No app password.")}</EmptyState>
        )}
        <ul className="mt-1">
          {devices?.map((device) => (
            <li
              key={device.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3 border-b"
            >
              <div className="flex flex-col min-w-0 grow basis-60">
                <strong className="font-medium break-words">
                  {device.description}
                </strong>
                <span className="text-xs text-muted-foreground">
                  {t("created_on", "Created on %{date}", {
                    date: formatDate(device.createdAt),
                  })}
                </span>
              </div>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                aria-label={t("revoke_device", "Revoke %{device}", {
                  device: device.description,
                })}
                onClick={() =>
                  void act(async (who) => {
                    await api.revoke(who.accountId, device.id);
                    setFresh((f) => (f?.id === device.id ? undefined : f));
                  })
                }
              >
                <Trash2 />
                {t("revoke", "Revoke")}
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};
