import { useTranslate } from "ra-core";
import { useCallback, useEffect, useState } from "react";
import { useInRouterContext, useSearchParams } from "react-router";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { BookingLinkPanel } from "../calendar/booking/BookingLinkPanel";
import type { BookingLinkApi } from "../calendar/booking/bookingApi";
import { IcsFeedPanel } from "../calendar/ics/IcsFeedPanel";
import type { IcsFeedApi } from "../calendar/ics/icsFeedApi";
import { PageShell } from "../layout/PageShell";
import { ScreenHeader, Tile } from "../settings/Tile";
import { ErrorState } from "../misc/ErrorState";
import { PasswordsPanel } from "./PasswordsPanel";
import { PhoneGuide } from "./PhoneGuide";
import {
  createPhonesApi,
  type Device,
  type PhoneAccount,
  type PhonesApi,
} from "./phonesApi";

const defaultApi = createPhonesApi();

export const DEVICE_TABS = ["guide", "passwords", "ics"] as const;
export type DeviceTab = (typeof DEVICE_TABS)[number];

const asTab = (value: string | null): DeviceTab =>
  DEVICE_TABS.find((tab) => tab === value) ?? "guide";

type Props = {
  api?: PhonesApi;
  icsApi?: IcsFeedApi;
  bookingApi?: BookingLinkApi;
  origin?: string;
  tab: DeviceTab;
  onTab: (tab: DeviceTab) => void;
};

const DevicesTabs = ({
  api = defaultApi,
  icsApi,
  bookingApi,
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
  // The first load (account, then list) failed; kept apart from `failed`, which
  // is an action (create, revoke) that failed on a screen that did load.
  const [loadFailure, setLoadFailure] = useState<{ error: unknown }>();
  const [attempt, setAttempt] = useState(0);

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
      .catch((error: unknown) => live && setLoadFailure({ error }));
    return () => {
      live = false;
    };
  }, [api, load, attempt]);

  const retry = () => {
    setLoadFailure(undefined);
    setAttempt((n) => n + 1);
  };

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
    <PageShell className="flex flex-col gap-6 py-4 md:py-6">
      <ScreenHeader
        title={d("title", "Devices")}
        subtitle={d(
          "subtitle",
          "Phones sync over IMAP, CalDAV and CardDAV. There is no ActiveSync.",
        )}
      />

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
        <TabsContent value="guide" className="pt-4">
          <Tile>
            <PhoneGuide email={account?.email} />
          </Tile>
        </TabsContent>
        <TabsContent value="passwords" className="pt-4">
          <Tile>
            {loadFailure ? (
              <ErrorState error={loadFailure.error} onRetry={retry} />
            ) : (
              <PasswordsPanel
                api={api}
                account={account}
                devices={devices}
                act={act}
              />
            )}
          </Tile>
        </TabsContent>
        <TabsContent value="ics" className="pt-4">
          <Tile>
            <IcsFeedPanel api={icsApi} origin={origin} />
          </Tile>
          <Tile>
            <BookingLinkPanel api={bookingApi} origin={origin} />
          </Tile>
        </TabsContent>
      </Tabs>
    </PageShell>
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

/** The Appareils screen: phone guide, app passwords, calendar link. */
export const DevicesPage = (props: Omit<Props, "tab" | "onTab">) =>
  useInRouterContext() ? <RoutedTabs {...props} /> : <LocalTabs {...props} />;

DevicesPage.path = "/devices";
