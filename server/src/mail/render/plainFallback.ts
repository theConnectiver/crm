// What a message looks like when its HTML is too hostile to sanitize: plain,
// readable text. Everything here runs in linear time.

import { HtmlTooDeepError } from "./depthGuard.ts";
import {
  sanitizeMessageHtml,
  textToHtml,
  type SanitizeOptions,
  type SanitizeResult,
} from "./sanitize.ts";

/** Elements whose content is not text to read. */
const HIDDEN = /^(?:script|style|title|template)$/;
const LINE_BREAKING = /^(?:br|p|div|tr|li|h[1-6]|table|blockquote)$/;
const TAG_NAME = /^\/?([a-z][a-z0-9-]*)/i;
/** Enough of a tag to read its name. */
const TAG_HEAD_CHARS = 40;

/**
 * The text of an HTML body, as safe HTML: every `<` and `>` left is escaped,
 * character references stay so that they display as the letters they stand for.
 */
function stripTags(html: string): string {
  const out: string[] = [];
  const text = (chunk: string) =>
    out.push(chunk.replace(/</g, "&lt;").replace(/>/g, "&gt;"));
  const closing = /<\/(script|style|title|template)(?![a-z0-9-])/gi;
  let at = 0;
  while (at < html.length) {
    const start = html.indexOf("<", at);
    if (start < 0) break;
    text(html.slice(at, start));
    if (html.startsWith("<!--", start)) {
      const end = html.indexOf("-->", start + 4);
      at = end < 0 ? html.length : end + 3;
      continue;
    }
    const head = html.slice(start + 1, start + TAG_HEAD_CHARS);
    const name = TAG_NAME.exec(head)?.[1]?.toLowerCase();
    if (name === undefined && !/^[!?/]/.test(head)) {
      // "a < b": not a tag.
      text("<");
      at = start + 1;
      continue;
    }
    const end = html.indexOf(">", start);
    if (end < 0) {
      at = html.length;
      break;
    }
    at = end + 1;
    if (name === undefined) continue;
    if (LINE_BREAKING.test(name)) out.push("\n");
    if (HIDDEN.test(name) && head[0] !== "/") {
      closing.lastIndex = at;
      let close = closing.exec(html);
      while (close && close[1]!.toLowerCase() !== name) {
        close = closing.exec(html);
      }
      at = close ? close.index : html.length;
    }
  }
  text(html.slice(at));
  const readable = out
    .join("")
    .replace(/[ \t\r\f]+/g, " ")
    .replace(/ ?\n[ \n]*/g, "\n")
    .trim();
  return readable === ""
    ? ""
    : `<div style="white-space: pre-wrap">${readable}</div>`;
}

/**
 * The sanitized HTML body, or its text when the HTML is nested too deep (empty
 * when there is none).
 */
export function sanitizeOrPlain(
  html: string,
  plain: string,
  options: SanitizeOptions = {},
): SanitizeResult {
  try {
    return sanitizeMessageHtml(html, options);
  } catch (error) {
    if (!(error instanceof HtmlTooDeepError)) throw error;
    return {
      html: plain === "" ? stripTags(html) : textToHtml(plain),
      css: "",
      remoteImages: 0,
      shownImages: 0,
    };
  }
}
