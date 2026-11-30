import { useTranslate } from "ra-core";

/**
 * Stand-in for a screen whose real page belongs to a later parcel (Antispam et
 * système, Accès IA). It keeps the route open: no "Page manquante".
 */
export const ScreenPlaceholder = ({ labelKey }: { labelKey: string }) => {
  const translate = useTranslate();
  return (
    <section>
      <h1 className="text-[22px] font-semibold">{translate(labelKey)}</h1>
      <p className="mt-6 text-center text-[13px] text-muted-foreground">
        {translate("crm.shell.not_available")}
      </p>
    </section>
  );
};

export const SystemPage = () => (
  <ScreenPlaceholder labelKey="crm.shell.items.system" />
);
SystemPage.path = "/system";

export const AiAccessPage = () => (
  <ScreenPlaceholder labelKey="crm.shell.items.ai_access" />
);
AiAccessPage.path = "/ai-access";
