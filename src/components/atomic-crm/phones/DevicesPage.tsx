import { useTranslate } from "ra-core";
import { useCallback, useEffect, useState } from "react";
import { useInRouterContext, useSearchParams } from "react-router";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { IcsFeedPanel } from "../calendar/ics/IcsFeedPanel";
import type { IcsFeedApi } from "../calendar/ics/icsFeedApi";
import { ConnectedPanel } from "./ConnectedPanel";
import { PasswordsPanel } from "./PasswordsPanel";
import { PhoneGuide } from "./PhoneGuide";
import {
  createPhonesApi,
  type Device,
  type PhoneAccount,
  type PhonesApi,
} from "./phonesApi";

const defaultApi = createPhonesApi();

export const DEVICE_TABS = ["guide", "passwords", "connected", "ics"] as const;
export type DeviceTab = (typeof DEVICE_TABS)[number];

const asTab = (value: string | null): DeviceTab =>
  DEVICE_TABS.find((tab) => tab === value) ?? "guide";

type Props = {
  api?: PhonesApi;
  icsApi?: IcsFeedApi;
  origin?: string;
  tab: DeviceTab;
  onTab: (tab: DeviceTab) => void;
};

const DevicesTabs = ({
  api = defaultApi,
  icsApi,
  origin,
  tab,
  onTab,
}: Props) => {
  const translate = useTranslate();
  const d = (key: string, _: string) => translate(`crm.devices.${key}`, { _ });
  const t = (key: string, _: string) => translate(`crm.phones.${key}`, { _ });

  const [account, setAccount] = useState<PhoneAccount>();
  const [devices, setDevices] = useState<Device[]>();
  const [failed, setFailed] = useState(false);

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
    if (!account) return false;
    setFailed(false);
    try {
      await work(account);
      await load(account);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  };

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6 max-w-[1000px]">
      <div className="flex flex-col gap-1">
        <h1 className="text-[22px] font-semibold">{d("title", "Devices")}</h1>
        <p className="text-muted-foreground">
          {d(
            "subtitle",
            "Phones sync over IMAP, CalDAV and CardDAV. There is no ActiveSync.",
          )}
        </p>
      </div>

      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t("error", "The request failed. Try again.")}
        </p>
      )}

      <Tabs value={tab} onValueChange={(value) => onTab(asTab(String(value)))}>
        <TabsList
          aria-label={d("sections", "Sections")}
          className="w-full justify-start overflow-x-auto"
        >
          {DEVICE_TABS.map((value) => (
            <TabsTrigger key={value} value={value} className="flex-none">
              {d(`tabs.${value}`, value)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="guide" className="pt-5">
          <PhoneGuide email={account?.email} />
        </TabsContent>
        <TabsContent value="passwords" className="pt-5">
          <PasswordsPanel
            api={api}
            account={account}
            devices={devices}
            act={act}
          />
        </TabsContent>
        <TabsContent value="connected" className="pt-5">
          <ConnectedPanel devices={devices} />
        </TabsContent>
        <TabsContent value="ics" className="pt-5">
          <IcsFeedPanel api={icsApi} origin={origin} />
        </TabsContent>
      </Tabs>
    </div>
  );
};

/** In the app the tab lives in the address (`/devices?tab=ics`), so it can be linked. */
const RoutedTabs = (props: Omit<Props, "tab" | "onTab">) => {
  const [params, setParams] = useSearchParams();
  return (
    <DevicesTabs
      {...props}
      tab={asTab(params.get("tab"))}
      onTab={(tab) => setParams({ tab }, { replace: true })}
    />
  );
};

const LocalTabs = (props: Omit<Props, "tab" | "onTab">) => {
  const [tab, setTab] = useState<DeviceTab>("guide");
  return <DevicesTabs {...props} tab={tab} onTab={setTab} />;
};

/** The Appareils screen: phone guide, app passwords, connected devices, calendar link. */
export const DevicesPage = (props: Omit<Props, "tab" | "onTab">) =>
  useInRouterContext() ? <RoutedTabs {...props} /> : <LocalTabs {...props} />;

DevicesPage.path = "/devices";
