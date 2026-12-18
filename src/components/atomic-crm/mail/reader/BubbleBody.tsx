import { useMemo, useRef, useState } from "react";
import { useTranslate } from "ra-core";
import { IconAction } from "../../misc/IconAction";
import { splitHtmlQuote } from "./quoteSplit";

/**
 * Like the reader frame: no script. `allow-same-origin` is added only so the
 * bubble can read the height of its own document (no script can run to abuse it).
 */
export const BUBBLE_SANDBOX =
  "allow-same-origin allow-popups allow-popups-to-escape-sandbox";

/** The body of one bubble: the new text, the quoted history folded behind a button. */
export const BubbleBody = ({
  document: html,
  own = false,
}: {
  document: string;
  own?: boolean;
}) => {
  const translate = useTranslate();
  const [showQuote, setShowQuote] = useState(false);
  const [size, setSize] = useState({ height: 120, width: 0 });
  const frame = useRef<HTMLIFrameElement>(null);
  const split = useMemo(
    () => (html ? splitHtmlQuote(html) : { body: html, quoted: "" }),
    [html],
  );
  const hasQuote = split.quoted !== "";
  const srcDoc = hasQuote && !showQuote ? `<!doctype html>${split.body}` : html;

  const measure = () => {
    const root = frame.current?.contentDocument?.documentElement;
    if (root)
      setSize({
        height: Math.max(root.scrollHeight, 24),
        width: root.scrollWidth,
      });
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="max-w-full overflow-x-auto">
        <iframe
          ref={frame}
          title={translate("crm.mail_reader.frame_title")}
          sandbox={BUBBLE_SANDBOX}
          referrerPolicy="no-referrer"
          srcDoc={srcDoc}
          onLoad={measure}
          style={{
            height: size.height,
            minWidth: size.width > 0 ? size.width : undefined,
          }}
          className="block w-full rounded-lg border-0 bg-white"
        />
      </div>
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
