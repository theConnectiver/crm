import { useState } from "react";
import { useStore, useTranslate } from "ra-core";

import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { IconAction } from "../../misc/IconAction";
import { HUB_SLOTS } from "../hubSlots";
import { NotesSection } from "./NotesSection";
import { useIsWide } from "./useIsWide";

/** Store key of the collapsed state, kept from one visit to the next. */
export const PANEL_COLLAPSED_KEY = "crm.hub.panel.collapsed";

/**
 * The side panel of the hub on a computer. From 1280 px it is a 320 px column
 * behind a 1 px edge that one icon collapses; under 1280 px the column is gone
 * and the same icon opens the sections in a sheet. A phone does not use it: the
 * sections fill the tabs (see `HubPage`).
 */
export const SidePanel = () => {
  const translate = useTranslate();
  const isWide = useIsWide();
  const [collapsed, setCollapsed] = useStore<boolean>(
    PANEL_COLLAPSED_KEY,
    false,
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const Deals = HUB_SLOTS.deals;
  const Tasks = HUB_SLOTS.tasks;
  const Files = HUB_SLOTS.files;
  const Infos = HUB_SLOTS.infos;
  const sections = (
    <div className="flex flex-col gap-4">
      <Deals />
      <Tasks />
      <NotesSection />
      <Files />
      <Infos />
    </div>
  );

  if (isWide && !collapsed) {
    return (
      <aside
        data-slot="side-panel"
        aria-label={translate("crm.hub.panel.title")}
        className="w-80 shrink-0 border-l pt-4 pl-6"
      >
        <div className="mb-2 flex justify-end">
          <IconAction
            action="sidePanel"
            label={translate("crm.hub.panel.hide")}
            aria-expanded
            onClick={() => setCollapsed(true)}
          />
        </div>
        {sections}
      </aside>
    );
  }

  if (isWide) {
    return (
      <div data-slot="side-panel" className="shrink-0 pt-4 pl-2">
        <IconAction
          action="sidePanel"
          label={translate("crm.hub.panel.show")}
          aria-expanded={false}
          onClick={() => setCollapsed(false)}
        />
      </div>
    );
  }

  return (
    <div data-slot="side-panel" className="shrink-0 pt-4 pl-2">
      <IconAction
        action="sidePanel"
        label={translate("crm.hub.panel.show")}
        aria-expanded={sheetOpen}
        onClick={() => setSheetOpen(true)}
      />
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent
          side="right"
          showCloseButton={false}
          className="overflow-y-auto p-4"
        >
          <SheetHeader className="p-0">
            <SheetTitle>{translate("crm.hub.panel.title")}</SheetTitle>
          </SheetHeader>
          {sections}
          <SheetClose
            render={
              <IconAction
                action="composerClose"
                variant="outline"
                label={translate("crm.contact_grid.close")}
              />
            }
          />
        </SheetContent>
      </Sheet>
    </div>
  );
};
