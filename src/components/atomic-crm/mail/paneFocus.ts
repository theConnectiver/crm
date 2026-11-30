// The one focus outline of a pane is carried by the pane itself
// (`:focus-within`), never by the controls inside it.
export const paneFocusOutline =
  "focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ring";

// Controls inside a pane draw no outline or ring of their own: the underline
// marks the focused control instead.
export const paneControlFocus =
  "focus-visible:ring-0 focus-visible:outline-0 focus-visible:underline";
