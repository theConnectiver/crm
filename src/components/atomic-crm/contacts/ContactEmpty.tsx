import { CreateButton } from "@/components/admin/create-button";
import { useState } from "react";
import { IconAction } from "../misc/IconAction";
import { useTranslate } from "ra-core";
import { Users } from "lucide-react";
import { EmptyState } from "../misc/EmptyState";

import useAppBarHeight from "../misc/useAppBarHeight";
import { DataImportButton } from "../dataImport/DataImportButton";
import { ContactCreateSheet } from "./ContactCreateSheet";
import { useIsMobile } from "@/hooks/use-mobile";

/** `reservedHeight`: px already taken above it (a page header), so the screen does not scroll. */
export const ContactEmpty = ({
  reservedHeight = 0,
}: {
  reservedHeight?: number;
}) => {
  const appbarHeight = useAppBarHeight();
  const isMobile = useIsMobile();
  const translate = useTranslate();
  const [createOpen, setCreateOpen] = useState(false);
  return (
    <>
      <ContactCreateSheet open={createOpen} onOpenChange={setCreateOpen} />
      <div
        className="flex flex-col justify-center items-center gap-3"
        style={{
          height: `calc(100dvh - ${appbarHeight + reservedHeight}px)`,
        }}
      >
        <EmptyState
          icon={Users}
          title={translate("resources.contacts.empty.title")}
        />
        <p className="-mt-2 mb-2 max-w-sm text-center text-sm text-muted-foreground">
          {translate("resources.contacts.empty.description")}
        </p>
        <div className="flex flex-row gap-2">
          {isMobile ? (
            <IconAction
              action="newContact"
              variant="outline"
              label={translate("resources.contacts.action.new")}
              onClick={() => setCreateOpen(true)}
            />
          ) : (
            <>
              <CreateButton label="resources.contacts.action.new" />
              <DataImportButton resource="contacts" />
            </>
          )}
        </div>
      </div>
    </>
  );
};
