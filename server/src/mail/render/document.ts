// The page the reader shows in a sandboxed frame (`src`, served by the `render` route). The CSP lives in
// the document itself, so it applies whatever the host page does: nothing runs,
// nothing is fetched, a form cannot be submitted, a base URL cannot be set.
// Images load from `data:` only, plus `https:` once the reader asked for them.

import { BLOCKED_IMAGE_CLASS } from "./sanitize.ts";

export function contentSecurityPolicy(allowRemoteImages: boolean): string {
  return [
    "default-src 'none'",
    `img-src data:${allowRemoteImages ? " https:" : ""}`,
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "script-src 'none'",
  ].join("; ");
}

/**
 * CSP of the HTTP response that serves the document to the reader's frame
 * (`/render` route). A frame loaded from a URL gets its own policy, not the
 * app's, so the inline styles of a message run here without loosening the app:
 * styles only inline, images as in the document, nothing else, and only this
 * app may frame it.
 */
export function responseContentSecurityPolicy(
  allowRemoteImages: boolean,
  nonce: string,
): string {
  return [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `img-src data:${allowRemoteImages ? " https:" : ""}`,
    `script-src 'nonce-${nonce}'`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "frame-ancestors 'self'",
  ].join("; ");
}

const BASE_CSS = `
html{color-scheme:light dark}
*{scrollbar-width:none}
*::-webkit-scrollbar{display:none}
body{margin:0;padding:12px;font:14px/1.5 system-ui,sans-serif;color:#1c1c1c;background:#fff;overflow-wrap:break-word}
a{color:#0b5cad}
img{max-width:100%;height:auto}
table{max-width:100%}
blockquote{margin:0 0 0 8px;padding-left:8px;border-left:2px solid #c8c8c8}
.${BLOCKED_IMAGE_CLASS}{display:inline-block;padding:0 4px;color:#555;background:#eee}
.${BLOCKED_IMAGE_CLASS}:empty{display:none}
`;

/**
 * Last word over a message's sheet: the frame is sized from the page height.
 * A layered `!important` beats any unlayered one, however specific, and the
 * sanitizer never lets a message write a layer.
 */
const PAGE_SIZE_CSS =
  "@layer page-size{html,body{height:auto!important;min-height:0!important;max-height:none!important}}";

export function buildDocument(
  bodyHtml: string,
  options: { allowRemoteImages: boolean; css?: string },
): string {
  const messageCss = options.css
    ? `<style>${options.css}</style><style>${PAGE_SIZE_CSS}</style>`
    : "";
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(options.allowRemoteImages)}"><meta name="referrer" content="no-referrer"><style>${BASE_CSS}</style>${messageCss}</head><body>${bodyHtml}</body></html>`;
}

/** Message type the framed page posts to its parent with its content height. */
export const HEIGHT_MESSAGE_TYPE = "crm-mail-height";

const heightScript = (nonce: string): string =>
  `<script nonce="${nonce}">(function(){var d=document,l=0;function p(){var h=Math.ceil(d.documentElement.getBoundingClientRect().height);if(h===l)return;l=h;parent.postMessage({type:"${HEIGHT_MESSAGE_TYPE}",height:h},"*")}if(window.ResizeObserver){var o=new ResizeObserver(p);o.observe(d.documentElement);o.observe(d.body)}addEventListener("load",p);d.addEventListener("load",p,true);p()})()</script>`;

/**
 * The document as served by the `render` route: its meta CSP lets exactly one
 * script run, the server-authored height reporter carrying this response's
 * nonce. The mail body is sanitized (no script) and cannot know the nonce, so
 * nothing from the message can run.
 */
export function frameDocument(document: string, nonce: string): string {
  const meta = document.replace(
    "script-src 'none'",
    `script-src 'nonce-${nonce}'`,
  );
  const end = meta.lastIndexOf("</body>");
  return end < 0
    ? meta
    : meta.slice(0, end) + heightScript(nonce) + meta.slice(end);
}
