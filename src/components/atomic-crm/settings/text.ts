import { useTranslate } from "ra-core";

/** Translate under `crm.reglages` (the texts of the Réglages screen). */
export const useT = () => {
  const translate = useTranslate();
  return (key: string, args: object = {}) =>
    translate(`crm.reglages.${key}`, args);
};

/** Plain text typed in a signature box, as the HTML the server stores. */
export const textToHtml = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r?\n/g, "<br>");

/** The signature HTML as the lines of text a person typed. */
export const htmlToPlain = (html: string): string => {
  const doc = new DOMParser().parseFromString(
    html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div)>/gi, "\n"),
    "text/html",
  );
  return (doc.body.textContent ?? "").replace(/\n+$/, "");
};
