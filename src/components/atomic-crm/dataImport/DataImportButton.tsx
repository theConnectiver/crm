import { useTranslate } from "ra-core";
import { IconActionLink } from "../misc/IconAction";
import { ImportPage } from "../misc/ImportPage";

import { useDataImportContext } from "./DataImportProvider";
import type { ImportableResourceName } from "./useImportableResources";

/**
 * Link to the single import page. Given a `resource`, the page opens on that
 * one; otherwise it opens on the first importable resource.
 */
export const DataImportButton = ({
  resource,
}: {
  resource?: ImportableResourceName;
}) => {
  const translate = useTranslate();
  const { resources } = useDataImportContext();
  const available = resource
    ? resources.filter(({ name }) => name === resource)
    : resources;

  // The resource may not be registered in this Admin, e.g. deals on mobile
  if (!available.length) return null;

  return (
    <IconActionLink
      action="import"
      variant="outline"
      label={translate(
        resource ? "crm.data_import.button" : "crm.data_import.title",
      )}
      to={
        resource ? `${ImportPage.path}?resource=${resource}` : ImportPage.path
      }
    />
  );
};
