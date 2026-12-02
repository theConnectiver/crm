// Panes, columns and windows draw no focus outline: a mouse click inside one
// must never frame it. Keyboard focus (`:focus-visible`) is shown on the
// control itself, one outline at a time, inset so no clip hides it.
export const paneControlFocus =
  "focus-visible:ring-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";
