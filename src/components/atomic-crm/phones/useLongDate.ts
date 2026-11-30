import { useLocale } from "ra-core";

/** A date written in the language of the screen ("30 novembre 2026"). */
export const useLongDate = () => {
  const locale = useLocale();
  return (iso: string | null) =>
    iso === null
      ? ""
      : new Date(iso).toLocaleDateString(locale, { dateStyle: "long" });
};
