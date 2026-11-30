import { Maximize2 } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState, type ReactNode, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { paneControlFocus, paneFocusOutline } from "../paneFocus";

/**
 * The composer as a window fixed to the bottom right of the screen (full screen
 * on a phone, or when the full-screen button is on). The window carries the one
 * focus outline; the controls inside only underline.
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
      className={`fixed z-40 flex flex-col bg-background shadow-lg outline-none ${paneFocusOutline} ${
        full
          ? "inset-0"
          : "right-6 bottom-0 max-h-[92vh] w-[min(600px,calc(100%-2rem))] rounded-t-lg border border-b-0 max-md:inset-0 max-md:w-auto max-md:max-h-none max-md:rounded-none max-md:border-0"
      }`}
    >
      <div className="flex items-center gap-2 border-b py-1.5 pr-2 pl-4">
        <strong className="flex-1 text-sm">
          {translate("crm.mail_compose.title")}
        </strong>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-pressed={full}
          aria-label={translate("crm.mail.reader.toggle_full")}
          className={`max-md:hidden ${paneControlFocus}`}
          onClick={() => setFull((on) => !on)}
        >
          <Maximize2 aria-hidden="true" />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        {children}
      </div>
    </div>
  );
};
