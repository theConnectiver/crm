import { useMemo, useState } from "react";
import { useTranslate } from "ra-core";
import { IconAction } from "../../misc/IconAction";
import { splitHtmlQuote } from "./quoteSplit";
import { FRAME_SANDBOX, renderPath } from "./readerApi";
import { useIframeAutoHeight } from "./useIframeAutoHeight";

const BUBBLE_MIN_HEIGHT = 24;

/**
 * The body of one bubble, framed from the `render` route so the mail keeps its
 * own styles (a `srcDoc` frame would inherit the app's CSP). The quoted history
 * is folded by the server behind a button.
 */
export const BubbleBody = ({
  accountId,
  messageId,
  showImages,
  document: html,
  own = false,
}: {
  accountId: string;
  messageId: string;
  showImages: boolean;
  /** Only read to know whether the message quotes something. */
  document: string;
  own?: boolean;
}) => {
  const translate = useTranslate();
  const [showQuote, setShowQuote] = useState(false);
  const { frameRef, height } = useIframeAutoHeight(BUBBLE_MIN_HEIGHT);
  const hasQuote = useMemo(
    () => html !== "" && splitHtmlQuote(html).quoted !== "",
    [html],
  );
  const src = renderPath(accountId, messageId, {
    showImages,
    quote: hasQuote && !showQuote ? "hide" : "show",
  });

  return (
    <div className="flex flex-col gap-1">
      {/* Remounted on a new address: changing `src` in place adds a history entry. */}
      <iframe
        key={src}
        ref={frameRef}
        title={translate("crm.mail_reader.frame_title")}
        sandbox={FRAME_SANDBOX}
        referrerPolicy="no-referrer"
        src={src}
        style={{ height }}
        className="block w-full rounded-lg border-0 bg-white"
      />
      {hasQuote ? (
        <IconAction
          action="showQuoted"
          label={translate(
            showQuote
              ? "crm.mail_reader.hide_quote"
              : "crm.mail_reader.show_quote",
          )}
          aria-expanded={showQuote}
          onClick={() => setShowQuote((now) => !now)}
          className={`self-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:ring-0 ${
            own
              ? "focus-visible:outline-brand-foreground"
              : "focus-visible:outline-ring"
          }`}
        />
      ) : null}
    </div>
  );
};
