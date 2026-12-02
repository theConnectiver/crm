import type { RaRecord, UseBulkExportOptions } from "ra-core";
import {
  useBulkExport,
  useGetResourceLabel,
  useResourceContext,
  useResourceTranslation,
} from "ra-core";

import { IconAction } from "@/components/atomic-crm/misc/IconAction";

/**
 * Export the selected rows
 *
 * To be used inside the <DataTable bulkActionsButtons> prop.
 *
 * @see {@link https://marmelab.com/shadcn-admin-kit/docs/bulkexportbutton/ BulkExportButton documentation}
 *
 * @example
 * import { BulkDeleteButton, BulkExportButton, DataTable, List } from '@/components/admin';
 *
 * export const PostList = () => (
 *   <List>
 *     <DataTable
 *       bulkActionsButtons={
 *         <>
 *           <BulkExportButton />
 *           <BulkDeleteButton />
 *         </>
 *       }
 *     >
 *       ...
 *     </DataTable>
 *   </List>
 * );
 */
export const BulkExportButton = <T extends RaRecord>({
  label: labelProp,
  onClick,
  ...props
}: BulkExportButtonProps<T>) => {
  const bulkExport = useBulkExport(props);
  const resource = useResourceContext(props);
  const getResourceLabel = useGetResourceLabel();
  const label = useResourceTranslation({
    resourceI18nKey: resource
      ? `resources.${resource}.action.export`
      : undefined,
    baseI18nKey: "ra.action.export",
    options: {
      name: resource ? getResourceLabel(resource, 1) : undefined,
    },
    userText: labelProp,
  });

  const handleClick = (
    event: Parameters<
      NonNullable<React.ComponentProps<typeof IconAction>["onClick"]>
    >[0],
  ) => {
    bulkExport();
    onClick?.(event);
  };

  return (
    <IconAction
      action="export"
      label={typeof label === "string" ? label : ""}
      onClick={handleClick}
      variant="outline"
      {...sanitizeRestProps(props)}
    />
  );
};

export type BulkExportButtonProps<T extends RaRecord> =
  UseBulkExportOptions<T> & {
    label?: string;
  } & Omit<React.ComponentProps<typeof IconAction>, "action" | "label">;

const sanitizeRestProps = <T extends RaRecord>({
  resource: _resource,
  exporter: _exporter,
  onClick: _onClick,
  label: _label,
  meta: _meta,
  ...rest
}: BulkExportButtonProps<T>) => rest;
