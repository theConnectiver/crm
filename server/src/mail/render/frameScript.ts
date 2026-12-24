// The one server-authored script of the framed message page. No import: the
// app's browser tests load this file to run the script for real. No message
// data is ever interpolated into it.

/** Message type the framed page posts to its parent with its content height. */
export const HEIGHT_MESSAGE_TYPE = "crm-mail-height";

/**
 * First element of a quoted history. Must stay equal to `QUOTE_SELECTOR` in
 * `src/components/atomic-crm/mail/reader/quoteSplit.ts` (a test checks it).
 */
export const QUOTE_SELECTOR =
  ".gmail_quote, blockquote[type=cite], .yahoo_quoted, #divRplyFwdMsg, blockquote";

/**
 * Removes the first quote and everything after it up to the end of the body.
 * Nodes are removed, so no message style (`!important` included) brings them
 * back. The parent is read before the node is detached.
 */
const FOLD_QUOTE = `var t=d.body.querySelector(${JSON.stringify(QUOTE_SELECTOR)});for(var n=t;n&&n!==d.body;){var up=n.parentNode,x=n===t?n:n.nextSibling;while(x){var a=x.nextSibling;x.remove();x=a}n=up}`;

const REPORT_HEIGHT = `var l=0;function p(){var h=Math.ceil(d.documentElement.getBoundingClientRect().height);if(h===l)return;l=h;parent.postMessage({type:"${HEIGHT_MESSAGE_TYPE}",height:h},"*")}if(window.ResizeObserver){var o=new ResizeObserver(p);o.observe(d.documentElement);o.observe(d.body)}addEventListener("load",p);d.addEventListener("load",p,true);p()`;

export const frameScript = (
  nonce: string,
  { hideQuote = false }: { hideQuote?: boolean } = {},
): string =>
  `<script nonce="${nonce}">(function(){var d=document;${hideQuote ? FOLD_QUOTE : ""}${REPORT_HEIGHT}})()</script>`;
