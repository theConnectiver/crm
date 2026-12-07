import { useTranslate } from "ra-core";
import { useState, type FormEvent } from "react";

import { Smartphone, KeySquare } from "lucide-react";

import { DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import type { Device, NewDevice, PhoneAccount, PhonesApi } from "./phonesApi";
import { useLongDate } from "./useLongDate";
import { FormDrawer } from "../misc/FormDrawer";
import { IconAction } from "../misc/IconAction";
import { IconChip, RowsSkeleton } from "../settings/Tile";
import { EmptyState as InviteState } from "../misc/EmptyState";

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
export const PasswordsPanel = ({ api, devices, act }: Props) => {
  const translate = useTranslate();
  const t = (key: string, _: string, args: object = {}) =>
    translate(`crm.phones.${key}`, { _, ...args });
  const d = (key: string, _: string) => translate(`crm.devices.${key}`, { _ });
  const formatDate = useLongDate();

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [isNameMissing, setIsNameMissing] = useState(false);
  const [fresh, setFresh] = useState<NewDevice>();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setName("");
      setIsNameMissing(false);
    }
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const description = name.trim();
    if (description === "") {
      setIsNameMissing(true);
      return;
    }
    const done = await act(async (who) => {
      setFresh(await api.create(who.accountId, description));
      setCopied(false);
      setCopyFailed(false);
    });
    if (done) onOpenChange(false);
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
              <IconAction
                action={copied ? "copied" : "copy"}
                variant="outline"
                label={copied ? t("copied", "Copied") : t("copy", "Copy")}
                type="button"
                onClick={copy}
              />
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

      <section aria-labelledby="passwords-list" className="flex flex-col">
        <div className="flex items-center justify-between gap-3">
          <h2
            id="passwords-list"
            className="text-lg font-semibold tracking-[-0.01em]"
          >
            {d("passwords.active_title", "Active app passwords")}
          </h2>
          {devices?.length !== 0 && (
            <IconAction
              action="add"
              variant="default"
              label={t("create", "Create app password")}
              type="button"
              onClick={() => setOpen(true)}
            />
          )}
        </div>
        {devices === undefined && (
          <RowsSkeleton label={translate("crm.errors.loading")} />
        )}
        {devices?.length === 0 && (
          <InviteState
            icon={KeySquare}
            title={d("passwords.empty", "No app password.")}
            action={{
              action: "add",
              label: t("create", "Create app password"),
              onClick: () => setOpen(true),
            }}
          />
        )}
        <ul className="mt-1">
          {devices?.map((device) => (
            <li
              key={device.id}
              className="flex items-center gap-3 border-b border-border/60 py-3 last:border-b-0"
            >
              <IconChip icon={Smartphone} />
              <div className="flex flex-col min-w-0 grow">
                <strong className="font-medium break-words">
                  {device.description}
                </strong>
                <span className="text-xs text-muted-foreground">
                  {t("created_on", "Created on %{date}", {
                    date: formatDate(device.createdAt),
                  })}
                </span>
              </div>
              <IconAction
                action="revoke"
                variant="outline"
                tone="danger"
                label={t("revoke_device", "Revoke %{device}", {
                  device: device.description,
                })}
                type="button"
                onClick={() =>
                  void act(async (who) => {
                    await api.revoke(who.accountId, device.id);
                    setFresh((f) => (f?.id === device.id ? undefined : f));
                  })
                }
              />
            </li>
          ))}
        </ul>
      </section>

      <FormDrawer open={open} onOpenChange={onOpenChange}>
        <form
          onSubmit={(event) => void create(event)}
          noValidate
          className="min-h-0 flex-1 flex flex-col"
        >
          <div className="box-content h-14 shrink-0 flex items-center pl-4 pr-13 border-b">
            <DrawerTitle className="min-w-0 flex-1 truncate">
              <span className="text-xl font-semibold">
                {t("new_title", "New app password")}
              </span>
            </DrawerTitle>
          </div>
          <div className="flex-1 overflow-y-auto flex flex-col gap-3 p-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor="device-name">
                {t("device_name", "Device name")}
              </Label>
              <Input
                id="device-name"
                value={name}
                maxLength={100}
                aria-invalid={isNameMissing}
                aria-describedby={
                  isNameMissing ? "device-name-error" : undefined
                }
                placeholder={t("device_placeholder", "Marie's iPhone")}
                onChange={(e) => {
                  setName(e.target.value);
                  setIsNameMissing(false);
                }}
              />
              {isNameMissing && (
                <p
                  id="device-name-error"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {t("device_name_required", "Enter a device name.")}
                </p>
              )}
            </div>
          </div>
          <div className="mt-auto border-t flex justify-end p-4">
            <IconAction
              action="save"
              variant="default"
              label={t("create_submit", "Create")}
              type="submit"
            />
          </div>
        </form>
      </FormDrawer>
    </div>
  );
};
