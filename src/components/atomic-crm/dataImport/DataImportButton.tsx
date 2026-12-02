import { useTranslate } from "ra-core";
import { IconAction } from "../misc/IconAction";

import { useDataImportContext } from "./DataImportProvider";
import type { ImportableResourceName } from "./useImportableResources";

/**
 * Imports a CSV file into the CRM. Given a `resource`, it imports into that one
 * and the dialog opens without a resource dropdown; otherwise the dialog offers
 * every importable resource.
 */
export const DataImportButton = ({
  resource,
}: {
  resource?: ImportableResourceName;
}) => {
  const translate = useTranslate();
  const { resources, isImporting, openDialog } = useDataImportContext();
  const available = resource
    ? resources.filter(({ name }) => name === resource)
    : resources;

  // The resource may not be registered in this Admin, e.g. deals on mobile
  if (!available.length) return null;

  return (
    <IconAction
      action="import"
      variant="outline"
      label={translate(
        resource ? "crm.data_import.button" : "crm.data_import.title",
      )}
      onClick={() => openDialog(resource)}
      disabled={isImporting}
    />
  );
};
