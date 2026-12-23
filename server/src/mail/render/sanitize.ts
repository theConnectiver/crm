// Server-side sanitizing of a received HTML body. The page that shows it never
// receives anything this module did not rebuild: a closed list of tags and
// attributes, a style sheet rewritten rule by rule (styleSheet.ts), no script of
// any kind, no remote request unless the reader asked for the images of this one
// message (and never from CSS).
//
// Library: sanitize-html (MIT), pinned in server/package.json. The allowlist
// below is ours; the library only parses and re-serializes.

import sanitizeHtml from "sanitize-html";
import { bodyAsDiv, checkedAttributes } from "./attributes.ts";
import { createDepthGuard } from "./depthGuard.ts";
import { ALLOWED_STYLES } from "./styleRules.ts";
import { sanitizeStyleSheets } from "./styleSheet.ts";

const ALLOWED_TAGS = [
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "caption",
  "center",
  "cite",
  "code",
  "col",
  "colgroup",
  "dd",
  "del",
  "div",
  "dl",
  "dt",
  "em",
  "font",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "ins",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "q",
  "s",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
];

/** Tags whose content is dropped with the tag (the library keeps the text of other removed tags). */
const DROP_WITH_CONTENT = [
  "script",
  "style",
  "textarea",
  "option",
  "noscript",
  "svg",
  "math",
  "template",
  "title",
  "head",
  "iframe",
  "object",
  "embed",
  "form",
  "select",
  "button",
  "audio",
  "video",
  "canvas",
  "applet",
  "frameset",
  "noframes",
];

/** Class of the stand-in shown for a blocked image; the page styles it. */
export const BLOCKED_IMAGE_CLASS = "mail-blocked-image";

const SAFE_LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);
const INLINE_IMAGE =
  /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
/** Inline (data:) images above this size are not kept. */
const MAX_INLINE_IMAGE_CHARS = 1_400_000;

const SAFE_CLASS = /^[A-Za-z0-9_-]{1,64}$/;
const CELL_ATTRIBUTES = [
  "colspan",
  "rowspan",
  "align",
  "valign",
  "width",
  "height",
  "bgcolor",
];
const ALIGNED_TAGS = ["div", "p", "h1", "h2", "h3", "h4", "h5", "h6"];

export type SanitizeOptions = {
  /** Keep `https:` images (this message only). Default: replace them by a marker. */
  allowRemoteImages?: boolean;
  /** Content-id → `data:` URI of an inline attachment the server already holds. */
  inlineImages?: ReadonlyMap<string, string>;
};

export type SanitizeResult = {
  html: string;
  /** The message's own style sheets, filtered; never contains `<`. */
  css: string;
  /** Images replaced by a marker (or that would be, when shown). */
  remoteImages: number;
  /** Images that stayed remote and will load. */
  shownImages: number;
};

const cidOf = (src: string): string =>
  decodeCid(src.slice(4).trim().replace(/^<|>$/g, ""));
function decodeCid(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The `cid:` references of a body, to fetch only the inline images it uses. */
export function referencedCids(html: string): Set<string> {
  const found = new Set<string>();
  for (const m of html.matchAll(/cid:([^"'\s)>]+)/gi)) {
    found.add(cidOf(`cid:${m[1]}`));
  }
  return found;
}

export function sanitizeMessageHtml(
  dirty: string,
  options: SanitizeOptions = {},
): SanitizeResult {
  const css = sanitizeStyleSheets(dirty);
  let remoteImages = 0;
  let shownImages = 0;
  const depth = createDepthGuard();

  // A tracking pixel is counted but left without text, so the page hides it.
  const blocked = (alt: string, isPixel: boolean) => {
    remoteImages += 1;
    return {
      tagName: "span",
      attribs: { class: BLOCKED_IMAGE_CLASS },
      text: isPixel ? "" : alt === "" ? "Image" : alt.slice(0, 120),
    };
  };

  const html = sanitizeHtml(dirty, {
    // Called first for every tag, allowed or not: throws past the nesting limit.
    onOpenTag: () => depth.open(),
    onCloseTag: () => depth.close(),
    allowedTags: ALLOWED_TAGS,
    nonTextTags: DROP_WITH_CONTENT,
    allowedAttributes: {
      a: ["href", "title", "rel", "target"],
      img: ["src", "alt", "title", "width", "height", "align", "border"],
      table: [
        "width",
        "height",
        "border",
        "cellpadding",
        "cellspacing",
        "align",
        "bgcolor",
      ],
      tr: ["align", "valign", "bgcolor"],
      td: CELL_ATTRIBUTES,
      th: CELL_ATTRIBUTES,
      col: ["span", "width"],
      font: ["color", "face", "size"],
      ...Object.fromEntries(ALIGNED_TAGS.map((tag) => [tag, ["align"]])),
      "*": ["style", "dir", "class"],
    },
    allowedClasses: { "*": [SAFE_CLASS] },
    allowedStyles: ALLOWED_STYLES,
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["data", "https"] },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    transformTags: {
      "*": (tagName, attribs) => ({
        tagName,
        attribs: checkedAttributes(attribs),
      }),
      body: (_tag, attribs) => ({
        tagName: "div",
        attribs: bodyAsDiv(attribs),
      }),
      a: (_tag, attribs) => {
        const out: Record<string, string> = {};
        for (const key of ["style", "class", "dir"] as const) {
          const v = attribs[key];
          if (v !== undefined) out[key] = v;
        }
        const href = parseLink(attribs.href);
        if (href !== undefined) {
          out.href = href;
          // The real address, readable on hover, whatever the visible text says.
          out.title = href;
        }
        out.rel = "noopener noreferrer";
        out.target = "_blank";
        return { tagName: "a", attribs: out };
      },
      img: (_tag, attribs) => {
        const alt = typeof attribs.alt === "string" ? attribs.alt : "";
        const src = (attribs.src ?? "").trim();
        const out: Record<string, string> = { alt };
        for (const key of [
          "width",
          "height",
          "align",
          "border",
          "style",
          "class",
          "dir",
        ] as const) {
          const v = attribs[key];
          if (v !== undefined) out[key] = v;
        }
        const isPixel = [attribs.width, attribs.height].some((v) =>
          /^\s*[01](?:px)?\s*$/.test(v ?? ""),
        );
        if (/^cid:/i.test(src)) {
          const inline = options.inlineImages?.get(cidOf(src));
          if (inline !== undefined)
            return { tagName: "img", attribs: { ...out, src: inline } };
          return blocked(alt, isPixel);
        }
        if (INLINE_IMAGE.test(src) && src.length <= MAX_INLINE_IMAGE_CHARS) {
          return { tagName: "img", attribs: { ...out, src } };
        }
        if (/^https?:/i.test(src)) {
          const url = parseHttps(src);
          if (options.allowRemoteImages === true && url !== undefined) {
            shownImages += 1;
            return { tagName: "img", attribs: { ...out, src: url } };
          }
          return blocked(alt, isPixel);
        }
        // Anything else (javascript:, file:, relative, empty): not an image we load.
        return {
          tagName: "span",
          attribs: { class: BLOCKED_IMAGE_CLASS },
          text: alt,
        };
      },
    },
  });
  return {
    html,
    css,
    remoteImages,
    shownImages,
  };
}

function parseLink(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  try {
    const url = new URL(raw.trim());
    return SAFE_LINK_PROTOCOLS.has(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function parseHttps(raw: string): string | undefined {
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" &&
      url.username === "" &&
      url.password === ""
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

/** A plain-text body as safe HTML: escaped, line breaks kept. */
export function textToHtml(text: string): string {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<div style="white-space: pre-wrap">${escaped}</div>`;
}
