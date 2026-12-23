// Presentation attributes of old-style mail markup, each value checked.

import { isColor, isFontFamily } from "./styleRules.ts";

type Attribs = Record<string, string>;

const DIMENSION = /^\d{1,4}(?:px|%)?$/;
const ALIGN = /^(?:left|right|center|justify|top|middle|bottom)$/i;

const CHECKS: Record<string, (value: string) => boolean> = {
  width: (v) => DIMENSION.test(v),
  height: (v) => DIMENSION.test(v),
  border: (v) => DIMENSION.test(v),
  cellpadding: (v) => DIMENSION.test(v),
  cellspacing: (v) => DIMENSION.test(v),
  align: (v) => ALIGN.test(v),
  valign: (v) => /^(?:top|middle|bottom|baseline)$/i.test(v),
  bgcolor: isColor,
  color: isColor,
  face: isFontFamily,
  size: (v) => /^[+-]?[1-7]$/.test(v),
};

/** Legacy colors are often written as six hex digits without `#`. */
const legacyColor = (value: string): string =>
  /^[0-9a-f]{6}$/i.test(value) ? `#${value}` : value;

/** A copy without the presentation attributes whose value is not accepted. */
export function checkedAttributes(attribs: Attribs): Attribs {
  return Object.fromEntries(
    Object.entries(attribs).flatMap(([name, raw]) => {
      const check = CHECKS[name];
      if (!check) return [[name, raw]];
      const value = /color$/.test(name) ? legacyColor(raw.trim()) : raw.trim();
      return check(value) ? [[name, value]] : [];
    }),
  );
}

/** `<body>` as a `<div>`: style and class stay, `bgcolor` becomes a style. */
export function bodyAsDiv(attribs: Attribs): Attribs {
  const color = legacyColor((attribs.bgcolor ?? "").trim());
  const style = [
    isColor(color) ? `background-color:${color}` : "",
    attribs.style ?? "",
  ]
    .filter((s) => s !== "")
    .join(";");
  return {
    ...(style === "" ? {} : { style }),
    ...(attribs.class === undefined ? {} : { class: attribs.class }),
    ...(attribs.dir === undefined ? {} : { dir: attribs.dir }),
  };
}
