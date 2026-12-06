import { useTranslate } from "ra-core";
import { useCallback, useEffect, useState } from "react";
import { AccessDenied } from "../misc/AccessDenied";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { useAdminAccess } from "../admin/useIsSuperAdmin";
import {
  createAiAccessApi,
  type AccessInfo,
  type AiAccessApi,
  type ApiKey,
} from "./aiAccessApi";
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
    <div className="flex flex-col gap-5 p-4 md:p-6 max-w-[1100px]">
      <div className="flex flex-col gap-1">
        <h1 className="text-[22px] font-semibold">
          {translate("crm.shell.items.ai_access")}
        </h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t("error")}
        </p>
      )}
      <Tabs defaultValue="keys">
        <TabsList
          aria-label={t("sections")}
          className="w-full justify-start overflow-x-auto"
        >
          <TabsTrigger value="keys" className="flex-none">
            {t("tabs.keys")}
          </TabsTrigger>
          <TabsTrigger value="log" className="flex-none">
            {t("tabs.log")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="keys" className="pt-5">
          <KeysPanel
            api={api}
            info={info}
            keys={keys}
            act={act}
            loadFailure={loadFailure}
            onRetry={retry}
          />
        </TabsContent>
        <TabsContent value="log" className="pt-5">
          <LogPanel api={api} keys={keys} version={version} />
        </TabsContent>
      </Tabs>
    </div>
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
