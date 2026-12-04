import { type ReactNode, useRef, useSyncExternalStore } from "react";
import { useTranslate } from "ra-core";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerVirtualKeyboardProvider,
} from "@/components/ui/drawer";
import { IconAction } from "./IconAction";

const TEXT_FIELD_SELECTOR = [
  "input:not([type=hidden], [type=checkbox], [type=radio], [type=file], [type=button], [type=submit], [type=reset], [type=image], [disabled])",
  "textarea:not([disabled])",
].join(", ");

const DESKTOP_QUERY = "(min-width: 768px)";

const subscribeDesktop = (notify: () => void) => {
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};

const useIsDesktop = () =>
  useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  );

export interface FormDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}

/**
 * A form sheet: a bounded side sheet (560 px at most, anchored right so the
 * sidebar stays visible) on desktop and a bottom sheet on a phone. Unlike a
 * Sheet, it keeps its content above the iOS software keyboard and stops drags
 * from panning the page behind it.
 *
 * It focuses the field marked with `data-autofocus` on open, with the caret at
 * the end of its text. The field must not focus itself (e.g. with `autoFocus`):
 * focused while the drawer still slides in from below the screen, iOS scrolls
 * it out of view.
 */
export const FormDrawer = ({
  open,
  onOpenChange,
  children,
}: FormDrawerProps) => {
  const popupRef = useRef<HTMLDivElement>(null);
  const translate = useTranslate();
  const isDesktop = useIsDesktop();

  const focusField = () => {
    const popup = popupRef.current;
    // Neutral initial focus: the marked or first field, never the close icon.
    const field =
      popup?.querySelector<HTMLElement>("[data-autofocus]") ??
      popup?.querySelector<HTMLElement>(TEXT_FIELD_SELECTOR);
    field?.focus({ preventScroll: true });
    if (field instanceof HTMLTextAreaElement) {
      // move cursor to end of text
      field.setSelectionRange(field.value.length, field.value.length);
    }
    return false;
  };

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      swipeDirection={isDesktop ? "right" : "down"}
    >
      <DrawerVirtualKeyboardProvider>
        <DrawerContent
          ref={popupRef}
          initialFocus={focusField}
          className="h-[calc(100dvh-1rem)] max-h-none pb-[max(var(--drawer-keyboard-inset),env(safe-area-inset-bottom))] data-[swipe-axis=x]:h-full data-[swipe-axis=x]:w-full data-[swipe-axis=x]:max-w-[560px] data-[swipe-axis=x]:flex-col data-[swipe-axis=x]:[--drawer-content-width:min(560px,100%)] data-[swipe-axis=x]:sm:[--drawer-content-width:min(560px,100%)]"
          aria-describedby={undefined}
        >
          {children}
          <DrawerClose
            render={
              <IconAction
                action="composerClose"
                className="absolute top-1.5 right-3"
                label={translate("ra.action.close")}
              />
            }
          />
        </DrawerContent>
      </DrawerVirtualKeyboardProvider>
    </Drawer>
  );
};
