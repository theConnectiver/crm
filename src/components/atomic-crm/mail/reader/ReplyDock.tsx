import type { ReactNode } from "react";

/**
 * The reply area, pinned to the bottom of the reading pane so it stays in view
 * while the conversation scrolls. On a phone it sits just above the action bar
 * (44 px) and the tab bar, and never taller than the visible viewport, so the
 * on-screen keyboard (dvh) and the home indicator are respected; from the
 * `@3xl` container width it follows the width of the thread.
 */
export const ReplyDock = ({ children }: { children: ReactNode }) => (
  <div
    data-reply-dock
    className="sticky bottom-[calc(var(--tab-bar-height,0px)+2.75rem)] z-10 -mx-4 mt-3 flex max-h-[60dvh] flex-col overflow-y-auto border-t bg-card px-4 pt-3 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_12px_-8px_rgb(0_0_0/0.25)] @3xl:-mx-8 @3xl:bottom-0 @3xl:px-8 @3xl:pb-0"
  >
    {children}
  </div>
);
