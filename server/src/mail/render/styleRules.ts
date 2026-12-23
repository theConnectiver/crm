// Which CSS declarations of a received message are kept, for inline `style`
// attributes and for style sheets alike. Closed property list, closed value
// patterns: nothing can name a remote resource (no `url(`, `image-set`, escape
// or comment) and every pattern runs in linear time.

const MAX_VALUE_CHARS = 600;

type Check = (value: string) => boolean;

const re =
  (pattern: RegExp): Check =>
  (value) =>
    pattern.test(value);
const keywords = (words: string): Check =>
  re(new RegExp(`^(?:${words})$`, "i"));
const either =
  (...checks: Check[]): Check =>
  (value) =>
    checks.some((check) => check(value));

/** Splits on whitespace (or commas), never inside parentheses. */
function split(value: string, separator: "space" | "comma"): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    const cut =
      depth === 0 && (separator === "comma" ? char === "," : /\s/.test(char));
    if (!cut) current += char;
    else {
      out.push(current.trim());
      current = "";
    }
  }
  out.push(current.trim());
  return separator === "space" ? out.filter((t) => t !== "") : out;
}

const tokens =
  (min: number, max: number, check: Check): Check =>
  (value) => {
    const found = split(value, "space");
    return found.length >= min && found.length <= max && found.every(check);
  };

export const isColor: Check = either(
  re(/^#[0-9a-f]{3,8}$/i),
  re(/^[a-z]{3,20}$/i),
  re(/^(?:rgba?|hsla?)\((?:[\d\s,.%/+-]|deg)+\)$/i),
);

const NUMBER = re(/^(?:\d{1,4}(?:\.\d{1,4})?|\.\d{1,4})$/);
const length = re(
  /^-?(?:\d{1,4}(?:\.\d{1,4})?|\.\d{1,4})(?:px|em|rem|%|pt)?$/i,
);
const size = either(length, keywords("auto"));
const maxSize = either(size, keywords("none"));
const box = tokens(1, 4, size);

function isGradient(value: string): boolean {
  const match = /^(?:repeating-)?(?:linear|radial)-gradient\((.*)\)$/is.exec(
    value,
  );
  if (!match) return false;
  const inner = match[1]!;
  if (!/^[a-z0-9#%.,()\s+-]*$/i.test(inner)) return false;
  let depth = 0;
  for (const char of inner) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (depth < 0) return false;
  }
  return (
    depth === 0 &&
    [...inner.matchAll(/([a-z-]*)\(/gi)].every((m) =>
      /^(?:rgba?|hsla?)$/i.test(m[1]!),
    )
  );
}

const borderStyle = keywords(
  "none|hidden|solid|dashed|dotted|double|groove|ridge|inset|outset",
);
const borderWidth = either(length, keywords("thin|medium|thick"));
const border = tokens(1, 3, either(borderWidth, borderStyle, isColor));

export function isFontFamily(value: string): boolean {
  return split(value, "comma").every((name) =>
    /^(?:[\w-]+(?:\s+[\w-]+)*|"[\w\s-]*"|'[\w\s-]*')$/.test(name),
  );
}

const fontSize = either(
  length,
  keywords(
    "xx-small|x-small|small|medium|large|x-large|xx-large|smaller|larger",
  ),
);
const lineHeight = either(length, keywords("normal"));
const fontWeight = keywords("normal|bold|bolder|lighter|[1-9]00");

/** `[style|weight]* size[/line-height] family`, nothing fancier. */
function isFont(value: string): boolean {
  const parts = split(value, "space");
  const at = parts.findIndex(
    (p) => !/^(?:italic|oblique|small-caps)$/i.test(p) && !fontWeight(p),
  );
  if (at < 0) return false;
  const [s, lh, ...rest] = parts[at]!.split("/");
  return (
    fontSize(s!) &&
    (lh === undefined || lineHeight(lh)) &&
    rest.length === 0 &&
    isFontFamily(parts.slice(at + 1).join(" "))
  );
}

const boxShadow: Check = either(keywords("none"), (value) =>
  split(value, "comma").every((shadow) => {
    const parts = split(shadow, "space").filter((p) => !/^inset$/i.test(p));
    const lengths = parts.filter(length);
    const colors = parts.filter((p) => !length(p));
    return (
      lengths.length >= 2 &&
      lengths.length <= 4 &&
      colors.length <= 1 &&
      colors.every(isColor)
    );
  }),
);

const PROPERTIES: Record<string, Check> = {
  color: isColor,
  background: either(isColor, isGradient),
  "background-color": isColor,
  "background-image": either(keywords("none"), isGradient),
  "font-size": fontSize,
  "font-weight": fontWeight,
  "font-style": keywords("normal|italic|oblique"),
  "font-family": isFontFamily,
  font: isFont,
  "text-align": keywords("left|right|center|justify|start|end"),
  "text-decoration": tokens(
    1,
    4,
    either(
      keywords(
        "none|underline|overline|line-through|solid|double|dotted|dashed|wavy",
      ),
      isColor,
    ),
  ),
  "text-transform": keywords("none|uppercase|lowercase|capitalize"),
  "text-indent": length,
  "letter-spacing": either(length, keywords("normal")),
  "word-spacing": either(length, keywords("normal")),
  "white-space": keywords("normal|nowrap|pre|pre-wrap|pre-line|break-spaces"),
  "word-break": keywords("normal|break-all|keep-all|break-word"),
  "overflow-wrap": keywords("normal|break-word|anywhere"),
  "word-wrap": keywords("normal|break-word"),
  "line-height": lineHeight,
  "vertical-align": either(
    keywords("top|middle|bottom|baseline|sub|super|text-top|text-bottom"),
    length,
  ),
  direction: keywords("ltr|rtl"),
  "list-style-type": keywords(
    "none|disc|circle|square|decimal|lower-alpha|upper-alpha|lower-roman|upper-roman",
  ),
  width: size,
  height: size,
  "min-width": size,
  "min-height": size,
  "max-width": maxSize,
  "max-height": maxSize,
  margin: box,
  padding: box,
  display: keywords(
    "none|block|inline|inline-block|table|inline-table|table-row|table-cell|table-row-group|table-header-group|table-footer-group|table-column|table-column-group|table-caption|list-item|flex|inline-flex",
  ),
  overflow: keywords("hidden|visible|auto"),
  visibility: keywords("visible|hidden|collapse"),
  opacity: either(NUMBER, re(/^\d{1,3}%$/)),
  "table-layout": keywords("auto|fixed"),
  float: keywords("left|right|none"),
  clear: keywords("left|right|both|none"),
  "box-sizing": keywords("border-box|content-box"),
  "box-shadow": boxShadow,
  "border-collapse": keywords("collapse|separate"),
  "border-spacing": tokens(1, 2, length),
  border,
  "border-width": tokens(1, 4, borderWidth),
  "border-style": tokens(1, 4, borderStyle),
  "border-color": tokens(1, 4, isColor),
  "border-radius": tokens(1, 4, length),
  ...Object.fromEntries(
    ["top", "right", "bottom", "left"].flatMap((side) => [
      [`padding-${side}`, size],
      [`margin-${side}`, size],
      [`border-${side}`, border],
      [`border-${side}-width`, borderWidth],
      [`border-${side}-style`, borderStyle],
      [`border-${side}-color`, isColor],
    ]),
  ),
  ...Object.fromEntries(
    ["top-left", "top-right", "bottom-left", "bottom-right"].map((corner) => [
      `border-${corner}-radius`,
      tokens(1, 2, length),
    ]),
  ),
};

/** `property` in lower case; `value` without its `!important`. */
export function isSafeDeclaration(property: string, value: string): boolean {
  if (!Object.hasOwn(PROPERTIES, property)) return false;
  if (value.length > MAX_VALUE_CHARS || /\\|\/\*/.test(value)) return false;
  return /^inherit$/i.test(value) || PROPERTIES[property]!(value);
}

/**
 * The same rules in the shape sanitize-html takes for inline styles: it only
 * calls `.test(value)` on each entry, so the entry need not be a real RegExp.
 */
export const ALLOWED_STYLES = {
  "*": Object.fromEntries(
    Object.keys(PROPERTIES).map((property) => [
      property,
      [
        {
          test: (value: string) => isSafeDeclaration(property, value),
        } as RegExp,
      ],
    ]),
  ),
};
