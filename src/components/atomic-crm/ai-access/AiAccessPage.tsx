import { useTranslate } from "ra-core";
import { useCallback, useEffect, useState } from "react";
import { PageShell } from "../layout/PageShell";
import { AccessDenied } from "../misc/AccessDenied";
import { ScreenHeader, Tile } from "../settings/Tile";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { useAdminAccess } from "../admin/useIsSuperAdmin";
import {
  createAiAccessApi,
  type AccessInfo,
  type AiAccessApi,
  type ApiKey,
} from "./aiAccessApi";
import { ConnectBlock } from "./ConnectBlock";
import { GrantsPanel } from "./GrantsPanel";
import { KeysPanel } from "./KeysPanel";
import { LogPanel } from "./LogPanel";

const defaultApi = createAiAccessApi();

const AiAccessScreen = ({ api = defaultApi }: { api?: AiAccessApi }) => {
  const translate = useTranslate();
  const t = (key: string) => translate(`crm.ai_access.${key}`);

  const [info, setInfo] = useState<AccessInfo>();
  const [keys, setKeys] = useState<ApiKey[]>();
  // `failed`: an action (create, revoke) failed. `loadFailure`: the first load did.
  const [failed, setFailed] = useState(false);
  const [loadFailure, setLoadFailure] = useState<{ error: unknown }>();
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    const [nextInfo, nextKeys] = await Promise.all([api.info(), api.keys()]);
    setInfo(nextInfo);
    setKeys(nextKeys);
  }, [api]);

  useEffect(() => {
    let live = true;
    load().catch((error) => live && setLoadFailure({ error }));
    return () => {
      live = false;
    };
  }, [load]);

  const retry = () => {
    setLoadFailure(undefined);
    load().catch((error) => setLoadFailure({ error }));
  };

  const act = async (work: () => Promise<void>) => {
    setFailed(false);
    try {
      await work();
      await load();
      setVersion((v) => v + 1);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  };

  return (
    <PageShell className="flex flex-col gap-6 py-4 md:py-6">
      <ScreenHeader
        title={translate("crm.shell.items.ai_access")}
        subtitle={t("subtitle")}
      />
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t("error")}
        </p>
      )}
      <Tile>
        <ConnectBlock info={info} />
      </Tile>
      <Tabs defaultValue="apps">
        <TabsList
          aria-label={t("sections")}
          className="w-full justify-start overflow-x-auto"
        >
          <TabsTrigger value="apps" className="flex-none">
            {t("tabs.apps")}
          </TabsTrigger>
          <TabsTrigger value="keys" className="flex-none">
            {t("tabs.keys")}
          </TabsTrigger>
          <TabsTrigger value="log" className="flex-none">
            {t("tabs.log")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="apps" className="pt-4">
          <Tile>
            <GrantsPanel api={api} showUser />
          </Tile>
        </TabsContent>
        <TabsContent value="keys" className="pt-4">
          <Tile>
            <KeysPanel
              api={api}
              info={info}
              keys={keys}
              act={act}
              loadFailure={loadFailure}
              onRetry={retry}
            />
          </Tile>
        </TabsContent>
        <TabsContent value="log" className="pt-4">
          <Tile>
            <LogPanel api={api} keys={keys} version={version} />
          </Tile>
        </TabsContent>
      </Tabs>
    </PageShell>
  );
};

/** The Accès IA screen. Only the super-admin sees it (the server answers 403 to anyone else). */
export const AiAccessPage = (props: { api?: AiAccessApi }) => {
  const access = useAdminAccess();
  if (access === "pending") return null;
  if (access === "denied") return <AccessDenied />;
  return <AiAccessScreen {...props} />;
};
AiAccessPage.path = "/ai-access";

export { AiAccessScreen };
