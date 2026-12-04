import { useRecordContext, useTranslate } from "ra-core";
import { IconAction } from "../misc/IconAction";
import type { Contact } from "../types";
import { useExportVCard } from "./useExportVCard";

export const ExportVCardButton = ({ className }: { className?: string }) => {
  const contact = useRecordContext<Contact>();
  const translate = useTranslate();
  const handleExport = useExportVCard();

  if (!contact) return null;

  return (
    <IconAction
      action="exportVCard"
      variant="outline"
      label={translate("resources.contacts.action.export_vcard", {
        _: "Export to vCard",
      })}
      onClick={handleExport}
      className={className}
    />
  );
};
