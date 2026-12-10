import { useState } from "react";
import { useTranslate } from "ra-core";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";

import { ActionGlyph } from "../misc/IconAction";
import { useInstallEntry } from "./useInstallEntry";

export const IosInstallSheet = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const translate = useTranslate();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom">
        <SheetHeader>
          <SheetTitle>{translate("crm.install.title")}</SheetTitle>
          <SheetDescription>{translate("crm.install.ios")}</SheetDescription>
        </SheetHeader>
      </SheetContent>
    </Sheet>
  );
};

const DISMISSED_KEY = "cosmo-install-banner-dismissed";
const wasDismissed = () => {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
};

/** Discreet banner on a phone; dismissing it hides it for good. */
export const InstallBanner = () => {
  const translate = useTranslate();
  const isMobile = useIsMobile();
  const entry = useInstallEntry();
  const [dismissed, setDismissed] = useState(wasDismissed);
  if (!isMobile || !entry.available || dismissed) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Private mode: the banner returns next visit.
    }
    setDismissed(true);
  };
  return (
    <>
      <div
        role="region"
        aria-label={translate("crm.install.title")}
        className="mb-3 flex items-center gap-2 rounded-xl border bg-card px-3 py-1 text-sm"
      >
        <Button
          type="button"
          variant="ghost"
          className="min-h-11 flex-1 justify-start gap-2 px-1"
          onClick={entry.run}
        >
          <ActionGlyph action="download" className="size-4" />
          {translate("crm.install.title")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label={translate("crm.install.dismiss")}
          onClick={dismiss}
        >
          <X aria-hidden="true" className="size-4" />
        </Button>
      </div>
      <IosInstallSheet
        open={entry.sheetOpen}
        onOpenChange={entry.setSheetOpen}
      />
    </>
  );
};
