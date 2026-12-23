// The `<style>` sheets of a received message, rebuilt: only style rules and
// safe `@media` blocks, only safe selectors, only the declarations allowed
// inline. The output is written by this module and cannot contain `<`, so it
// cannot close the `<style>` element it is put in.

import { Parser } from "htmlparser2";
import postcss, { type ChildNode, type Root } from "postcss";
import { isSafeDeclaration } from "./styleRules.ts";

/** Characters of sheet text read per message. */
const MAX_SHEET_CHARS = 200_000;
const MAX_SELECTOR_CHARS = 1_000;
const MAX_MEDIA_DEPTH = 2;
/**
 * Open elements allowed at once. The parser, here and in the sanitizer, costs
 * time proportional to this depth per tag, so an unbounded one is quadratic.
 * Real newsletters stay well under 200.
 */
export const MAX_HTML_DEPTH = 500;

export class HtmlTooDeepError extends Error {
  constructor() {
    super(`HTML nested deeper than ${MAX_HTML_DEPTH} elements`);
    this.name = "HtmlTooDeepError";
  }
}
/** No `<`, backslash, quote or slash. */
const SELECTOR = /^[\w\s.#,:>+~*()[\]=^$|-]+$/;
const MEDIA_QUERY = /^[a-z0-9\s():,.-]+$/i;

type Sheet = { text: string; media: string };

/** A media query we keep: never the dark scheme (white paper) nor print. */
const isSafeMedia = (query: string): boolean =>
  query.length <= MAX_SELECTOR_CHARS &&
  MEDIA_QUERY.test(query) &&
  !/print|prefers-color-scheme\s*:\s*dark/i.test(query);

/**
 * The sheets of a body. A real (linear) HTML parser, not a regex: it skips
 * comments, conditional ones included. It runs before the sanitizer and is its
 * guard: it throws `HtmlTooDeepError` as soon as the nesting gets too deep.
 */
function collectSheets(html: string): Sheet[] {
  const sheets: Sheet[] = [];
  let open: { chunks: string[]; media: string } | undefined;
  let total = 0;
  let depth = 0;
  const parser = new Parser({
    onopentag(name, attribs) {
      depth += 1;
      if (depth > MAX_HTML_DEPTH) throw new HtmlTooDeepError();
      if (name === "style") {
        open = { chunks: [], media: (attribs.media ?? "").trim() };
      }
    },
    ontext(text) {
      open?.chunks.push(text);
    },
    onclosetag(name) {
      depth -= 1;
      if (name !== "style" || !open) return;
      const text = open.chunks.join("");
      // A sheet over the budget is left out whole: half a sheet is not a sheet.
      if (total + text.length <= MAX_SHEET_CHARS) {
        total += text.length;
        sheets.push({ text, media: open.media });
      }
      open = undefined;
    },
  });
  parser.end(html);
  return sheets;
}

function rebuild(nodes: ChildNode[], depth: number): string {
  return nodes
    .map((node) => {
      if (node.type === "rule") return rebuildRule(node);
      if (
        node.type !== "atrule" ||
        node.name.toLowerCase() !== "media" ||
        depth >= MAX_MEDIA_DEPTH ||
        !isSafeMedia(node.params)
      ) {
        return "";
      }
      const inner = rebuild(node.nodes ?? [], depth + 1);
      return inner === "" ? "" : `@media ${node.params}{${inner}}`;
    })
    .join("");
}

function rebuildRule(rule: Extract<ChildNode, { type: "rule" }>): string {
  const selector = rule.selector.trim();
  if (
    selector.length > MAX_SELECTOR_CHARS ||
    !SELECTOR.test(selector) ||
    /url|mail-blocked-image/i.test(selector)
  ) {
    return "";
  }
  const declarations = rule.nodes.flatMap((node) => {
    if (node.type !== "decl") return [];
    const property = node.prop.toLowerCase();
    if (!isSafeDeclaration(property, node.value)) return [];
    return [`${property}:${node.value}${node.important ? " !important" : ""}`];
  });
  return declarations.length === 0
    ? ""
    : `${selector}{${declarations.join(";")}}`;
}

export function sanitizeStyleSheets(html: string): string {
  return collectSheets(html)
    .map(({ text, media }) => {
      const query = /^(?:all|screen)?$/i.test(media) ? "" : media;
      if (query !== "" && !isSafeMedia(query)) return "";
      let root: Root;
      try {
        // `map: false`: never follow a source map comment of the message.
        root = postcss.parse(text.replace(/<!--|-->/g, ""), { map: false });
      } catch {
        // A message with broken CSS is still readable: that sheet is dropped.
        return "";
      }
      const css = rebuild(root.nodes, 0);
      return css === "" || query === "" ? css : `@media ${query}{${css}}`;
    })
    .join("\n")
    .trim();
}
