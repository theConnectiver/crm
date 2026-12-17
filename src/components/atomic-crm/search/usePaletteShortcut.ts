import { useEffect } from "react";

const isEditableTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.closest("input, textarea, select, [contenteditable='true']") !==
      null);

/**
 * Opens the command palette on Ctrl/Cmd+K anywhere, and on `/` outside a text
 * field, so a slash can still be typed in a search or a form.
 */
export const usePaletteShortcut = (onOpen: () => void) => {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const commandKey = event.ctrlKey || event.metaKey;
      const opensWithCommand =
        commandKey &&
        !event.altKey &&
        (event.key.toLowerCase() === "k" || event.code === "KeyK");
      const opensWithSlash =
        event.key === "/" &&
        !commandKey &&
        !event.altKey &&
        !isEditableTarget(event.target);
      if (!opensWithCommand && !opensWithSlash) return;
      event.preventDefault();
      onOpen();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onOpen]);
};
