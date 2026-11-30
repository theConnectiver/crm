import DOMPurify from "dompurify";
import {
  Bold,
  Italic,
  List,
  ListOrdered,
  Quote,
  Underline,
} from "lucide-react";
import { useTranslate } from "ra-core";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { paneControlFocus } from "../paneFocus";

const COMMANDS = [
  { key: "bold", command: "bold", icon: <Bold /> },
  { key: "italic", command: "italic", icon: <Italic /> },
  { key: "underline", command: "underline", icon: <Underline /> },
  { key: "bullets", command: "insertUnorderedList", icon: <List /> },
  { key: "numbered", command: "insertOrderedList", icon: <ListOrdered /> },
  {
    key: "quote",
    command: "formatBlock",
    argument: "blockquote",
    icon: <Quote />,
  },
] as const satisfies readonly {
  key: string;
  command: string;
  argument?: string;
  icon: ReactNode;
}[];

/**
 * The message body. HTML in, HTML out; the server sanitizes what is sent, and
 * what is loaded here goes through DOMPurify too. Pasting and dropping keep
 * the text only, so a page's markup never enters the message. One border and
 * one focus marker (the border colour); the pane carries the outline.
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
      surface.current.innerHTML = DOMPurify.sanitize(initialHtml);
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
    <div className="rounded-md border border-input focus-within:border-ring">
      <div
        role="toolbar"
        aria-label={translate("crm.mail_compose.format.label")}
        className="flex flex-wrap gap-0.5 border-b border-input p-1"
      >
        {COMMANDS.map((item) => {
          const label = translate(`crm.mail_compose.format.${item.key}`);
          return (
            <Button
              key={item.key}
              type="button"
              variant="ghost"
              size="icon-sm"
              className={paneControlFocus}
              aria-label={label}
              title={label}
              // Keep the selection in the text while the button is pressed.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                surface.current?.focus();
                document.execCommand(
                  item.command,
                  false,
                  "argument" in item ? item.argument : undefined,
                );
                emit();
              }}
            >
              {item.icon}
            </Button>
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
        className="min-h-48 px-2.5 py-2 text-sm outline-none [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6"
        onInput={emit}
        onPaste={(event) => {
          event.preventDefault();
          insertText(event.clipboardData.getData("text/plain"));
        }}
      />
    </div>
  );
};
