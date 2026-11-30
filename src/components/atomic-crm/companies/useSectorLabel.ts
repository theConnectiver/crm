import { useTranslate } from "ra-core";

/** Sector label in the current language; falls back to the configured label. */
export const useSectorLabel = () => {
  const translate = useTranslate();
  return (sector: { value: string; label: string }) =>
    translate(`crm.companies.sectors.${sector.value}`, { _: sector.label });
};
