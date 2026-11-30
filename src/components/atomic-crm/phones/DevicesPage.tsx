import { Check, Copy, Trash2 } from "lucide-react";
import { useTranslate } from "ra-core";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

import { PhoneGuide } from "./PhoneGuide";
import {
  createPhonesApi,
  type Device,
  type NewDevice,
  type PhoneAccount,
  type PhonesApi,
} from "./phonesApi";

const defaultApi = createPhonesApi();

const formatDate = (iso: string | null) =>
  iso === null
    ? ""
    : new Date(iso).toLocaleDateString(undefined, { dateStyle: "long" });

/** Per-device app passwords and the phone guide: the page behind "My devices". */
export const DevicesPage = ({ api = defaultApi }: { api?: PhonesApi }) => {
  const translate = useTranslate();
  const t = (key: string, _: string, args: object = {}) =>
    translate(`crm.phones.${key}`, { _, ...args });

  const [account, setAccount] = useState<PhoneAccount>();
  const [devices, setDevices] = useState<Device[]>();
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<NewDevice>();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const load = useCallback(
    async (who: PhoneAccount) => setDevices(await api.list(who.accountId)),
    [api],
  );

  useEffect(() => {
    let live = true;
    api
      .account()
      .then(async (who) => {
        if (!live) return;
        setAccount(who);
        await load(who);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [api, load]);

  const act = async (work: (who: PhoneAccount) => Promise<void>) => {
    if (!account) return;
    setFailed(false);
    try {
      await work(account);
      await load(account);
    } catch {
      setFailed(true);
    }
  };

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
    <div className="max-w-2xl mx-auto mt-4 mb-4">
      <Card>
        <CardContent className="flex flex-col gap-6">
          <div>
            <h1 className="text-xl font-semibold">
              {t("title", "My devices")}
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              {t(
                "intro",
                "Create one app password per phone. You can revoke it at any time; the next sync of that phone is then refused.",
              )}
            </p>
          </div>

          <form onSubmit={create} className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1 grow">
              <Label htmlFor="device-name">
                {t("device_name", "Device name")}
              </Label>
              <Input
                id="device-name"
                value={name}
                maxLength={100}
                placeholder={t("device_placeholder", "Marie's iPhone")}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={name.trim() === "" || !account}>
              {t("create", "Create app password")}
            </Button>
          </form>

          <div role="status" aria-live="polite">
            {fresh && (
              <div className="flex flex-col gap-2">
                <p className="font-medium">
                  {t("secret_title", "App password for %{device}", {
                    device: fresh.description,
                  })}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <code
                    className="font-mono text-base break-all"
                    data-testid="app-secret"
                  >
                    {fresh.secret}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={copy}
                  >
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
                <p className="text-sm text-muted-foreground">
                  {t(
                    "secret_notice",
                    "Copy it now: it will not be shown again.",
                  )}
                </p>
              </div>
            )}
          </div>

          {failed && (
            <p role="alert" className="text-sm text-destructive">
              {t("error", "The request failed. Try again.")}
            </p>
          )}

          <Separator />

          <section aria-labelledby="devices-list">
            <h2 id="devices-list" className="text-lg font-semibold">
              {t("list_title", "Your devices")}
            </h2>
            {devices?.length === 0 && (
              <p className="text-sm text-muted-foreground mt-2">
                {t("empty", "No device yet.")}
              </p>
            )}
            <ul className="divide-y mt-2">
              {devices?.map((device) => (
                <li
                  key={device.id}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <div>
                    <p className="font-medium">{device.description}</p>
                    <p className="text-sm text-muted-foreground">
                      {t("created_on", "Created on %{date}", {
                        date: formatDate(device.createdAt),
                      })}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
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

          <Separator />

          <PhoneGuide email={account?.email} />
        </CardContent>
      </Card>
    </div>
  );
};

DevicesPage.path = "/devices";
