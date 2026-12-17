import { usePermissions } from "ra-core";

/**
 * Whether the role may read an entity, for the menu only (the server still
 * answers 403). Gated entries stay hidden while the rights load, so none
 * flashes. A provider that reports no list (demo data) shows everything.
 */
export const useCanRead = (): ((entity: string) => boolean) => {
  const { permissions, isPending } = usePermissions<{
    readable?: string[];
  }>();
  return (entity) =>
    !isPending &&
    (permissions?.readable === undefined ||
      permissions.readable.includes(entity));
};
