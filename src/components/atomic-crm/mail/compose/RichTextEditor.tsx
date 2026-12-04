import DOMPurify from "dompurify";
import { useTranslate } from "ra-core";
import { useEffect, useRef } from "react";
import type { ActionKey } from "../../misc/actionIcons";
import { IconAction } from "../../misc/IconAction";
import { paneControlFocus } from "../paneFocus";

const COMMANDS = [
  { key: "bold", command: "bold", action: "formatBold" },
  { key: "italic", command: "italic", action: "formatItalic" },
  { key: "underline", command: "underline", action: "formatUnderline" },
  {
    key: "bullets",
    command: "insertUnorderedList",
    action: "formatBullets",
  },
  {
    key: "numbered",
    command: "insertOrderedList",
    action: "formatNumbered",
  },
  {
    key: "quote",
    command: "formatBlock",
    argument: "blockquote",
    action: "formatQuote",
  },
] as const satisfies readonly {
  key: string;
  command: string;
  argument?: string;
  action: ActionKey;
}[];

/**
 * The message body. HTML in, HTML out; the server sanitizes what is sent, and
 * what is loaded here goes through DOMPurify too. Pasting and dropping keep
 * the text only, so a page's markup never enters the message. One border and
 * no outline of its own (the caret marks focus); no pane carries one.
 */
export const RichTextEditor = ({
  label,
  initialHtml,
  onChange,
}: {
  label: string;
  /** Read once, when the editor mounts: give it a `key` to load another body. */
  initialHtml: string;
  onChange: (html: string) => void;
}) => {
  const translate = useTranslate();
  const surface = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (surface.current) {
      surface.current.innerHTML = DOMPurify.sanitize(initialHtml, {
        // The CSP forbids inline styles: drop them rather than loosen it.
        FORBID_ATTR: ["style"],
      });
    }
    // Only the first value: later edits live in the DOM.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emit = () => onChange(surface.current?.innerHTML ?? "");

  const insertText = (text: string) => {
    surface.current?.focus();
    document.execCommand("insertText", false, text);
    emit();
  };

  // Native listeners: React's onBeforeInput is a synthetic event, not the DOM one.
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const onDrop = (event: DragEvent) => {
      // Drops from another page carry HTML; only the plain text goes in.
      event.preventDefault();
      insertText(event.dataTransfer?.getData("text/plain") ?? "");
    };
    const onBeforeInput = (event: InputEvent) => {
      if (
        event.inputType !== "insertFromDrop" &&
        event.inputType !== "insertFromPaste"
      ) {
        return;
      }
      event.preventDefault();
      insertText(event.dataTransfer?.getData("text/plain") ?? "");
    };
    element.addEventListener("drop", onDrop);
    element.addEventListener("beforeinput", onBeforeInput);
    return () => {
      element.removeEventListener("drop", onDrop);
      element.removeEventListener("beforeinput", onBeforeInput);
    };
    // Rebound when onChange changes, so emit always calls the latest handler.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onChange]);

  return (
    <div>
      <div
        role="toolbar"
        aria-label={translate("crm.mail_compose.format.label")}
        className="flex flex-wrap gap-0.5 border-b px-3 py-1"
      >
        {COMMANDS.map((item) => {
          const label = translate(`crm.mail_compose.format.${item.key}`);
          return (
            <IconAction
              key={item.key}
              action={item.action}
              label={label}
              className={paneControlFocus}
              // Keep the selection in the text while the button is pressed.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                surface.current?.focus();
                // Format with tags (<b>, <i>), never style attributes (CSP).
                document.execCommand("styleWithCSS", false, "false");
                document.execCommand(
                  item.command,
                  false,
                  "argument" in item ? item.argument : undefined,
                );
                emit();
              }}
            />
          );
        })}
      </div>
      <div
        ref={surface}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        contentEditable
        suppressContentEditableWarning
        className="min-h-48 px-4 py-3 text-[15px] leading-relaxed outline-none [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6"
        onInput={emit}
        onPaste={(event) => {
          event.preventDefault();
          insertText(event.clipboardData.getData("text/plain"));
        }}
      />
    </div>
  );
};
