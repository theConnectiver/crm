import { useEffect, useState } from "react";

import { Switch } from "@/components/ui/switch";

import { IconAction } from "../misc/IconAction";
import {
  currentSubscription,
  readPushSupport,
  subscribeThisDevice,
} from "./pushSupport";
import { rememberEndpoint, resyncPushDevice } from "./pushResync";
import type { PushPrefs, SettingsApi } from "./settingsApi";
import { SaveStatus } from "./common";
import { useT } from "./text";

const TRIGGERS = ["mail", "invitation", "reminder", "overdue"] as const;

/** One surface: the row carries the single focus outline, not the switch. */
const ROW =
  "group/field-label flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md outline-0 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring has-[[data-disabled]]:cursor-default";

const Row = ({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) => (
  <label className={ROW}>
    <span>{label}</span>
    <Switch
      checked={checked}
      disabled={disabled}
      onCheckedChange={onChange}
      aria-label={label}
    />
  </label>
);

/** Réglages > Notifications: this device, what to be told about, and a test. */
export const NotificationsPanel = ({ api }: { api: SettingsApi }) => {
  const t = useT();
  const support = readPushSupport();
  const [deviceOn, setDeviceOn] = useState(false);
  const [prefs, setPrefs] = useState<PushPrefs>();
  const [unavailable, setUnavailable] = useState(false);
  const [state, setState] = useState("idle");
  const usable = support === "ok";

  useEffect(() => {
    let live = true;
    api
      .pushPrefs()
      .then((value) => live && setPrefs(value))
      .catch(() => live && setState("failed"));
    if (usable) {
      const resync =
        Notification.permission === "granted"
          ? resyncPushDevice(api)
          : currentSubscription().then((sub) => sub !== null);
      resync
        .catch(() => currentSubscription().then((sub) => sub !== null))
        .then((on) => live && setDeviceOn(on))
        .catch(() => live && setState("failed"));
    }
    return () => {
      live = false;
    };
  }, [api, usable]);

  const toggleDevice = async (next: boolean) => {
    setState("idle");
    try {
      if (next) {
        const input = await subscribeThisDevice(api.pushPublicKey);
        if (!input) return;
        await api.subscribePush(input);
        rememberEndpoint(input.endpoint);
        setDeviceOn(true);
      } else {
        const sub = await currentSubscription();
        if (sub) {
          await api.unsubscribePush(sub.endpoint);
          await sub.unsubscribe();
        }
        rememberEndpoint(null);
        setDeviceOn(false);
      }
    } catch (error) {
      // A 404 on the public key means the server has no push keys.
      if ((error as { status?: number }).status === 404) setUnavailable(true);
      else setState("failed");
    }
  };

  const toggleTrigger = async (key: (typeof TRIGGERS)[number], on: boolean) => {
    if (!prefs) return;
    const previous = prefs;
    setState("idle");
    setPrefs({ ...prefs, [key]: on });
    try {
      setPrefs(await api.savePushPrefs({ ...prefs, [key]: on }));
      setState("saved");
    } catch {
      setPrefs(previous);
      setState("failed");
    }
  };

  const test = async () => {
    try {
      const { sent } = await api.testPush();
      setState(
        sent > 0
          ? t("notifications.test_sent")
          : t("notifications.test_failed"),
      );
    } catch {
      setState("failed");
    }
  };

  const notice =
    support === "unsupported"
      ? t("notifications.unsupported")
      : support === "ios-install"
        ? t("notifications.ios_install")
        : support === "denied"
          ? t("notifications.denied")
          : unavailable
            ? t("notifications.disabled")
            : null;

  return (
    <section className="flex max-w-[620px] flex-col gap-1">
      <h2 className="text-base font-semibold">{t("tabs.notifications")}</h2>
      <p className="pb-1.5 text-xs text-muted-foreground">
        {t("notifications.intro")}
      </p>
      {notice && <p className="py-2 text-[13px]">{notice}</p>}
      {usable && !unavailable && (
        <>
          <div className="flex items-center gap-2">
            <div className="grow">
              <Row
                label={t("notifications.device")}
                checked={deviceOn}
                onChange={(next) => void toggleDevice(next)}
              />
            </div>
            {deviceOn && (
              <IconAction
                action="testNotification"
                variant="outline"
                label={t("notifications.test")}
                onClick={() => void test()}
              />
            )}
          </div>
          {TRIGGERS.map((key) => (
            <Row
              key={key}
              label={t(`notifications.${key}`)}
              checked={prefs?.[key] ?? false}
              disabled={!prefs}
              onChange={(next) => void toggleTrigger(key, next)}
            />
          ))}
        </>
      )}
      <SaveStatus state={state} />
    </section>
  );
};
