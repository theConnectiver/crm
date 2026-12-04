import { useTranslate } from "ra-core";
import { useState, type ReactNode, type Ref } from "react";
import { IconAction } from "../../misc/IconAction";
import { paneControlFocus } from "../paneFocus";

/**
 * The composer as a window fixed to the bottom right of the screen (full screen
 * on a phone, or when the full-screen button is on; the full-screen surface
 * holds one centred column of 720 px at most). The window draws no
 * focus outline; keyboard focus shows on the control inside.
 */
export const ComposeWindow = ({
  windowRef,
  children,
}: {
  windowRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}) => {
  const translate = useTranslate();
  const [full, setFull] = useState(false);
  return (
    <div
      ref={windowRef}
      role="dialog"
      aria-label={translate("crm.mail.reader.compose_window")}
      tabIndex={-1}
      className={`fixed z-40 max-md:z-50 flex flex-col bg-background shadow-lg outline-none ${
        full
          ? "inset-0 overflow-auto"
          : "right-6 bottom-0 max-h-[92vh] w-[min(600px,calc(100%-2rem))] rounded-t-lg border border-b-0 max-md:inset-0 max-md:w-auto max-md:max-h-none max-md:rounded-none max-md:border-0"
      }`}
    >
      <div
        className={
          full
            ? "mx-auto flex min-h-0 w-full max-w-[720px] flex-1 flex-col"
            : "contents"
        }
      >
        <div className="flex items-center gap-2 border-b pt-[max(0.375rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-1.5 pl-[max(1rem,env(safe-area-inset-left))]">
          <strong className="flex-1 text-sm">
            {translate("crm.mail_compose.title")}
          </strong>
          <IconAction
            action="composerFull"
            aria-pressed={full}
            label={translate("crm.mail.reader.toggle_full")}
            className={`max-md:hidden ${paneControlFocus}`}
            onClick={() => setFull((on) => !on)}
          />
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-auto">
          {children}
        </div>
      </div>
    </div>
  );
};
