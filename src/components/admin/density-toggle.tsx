import { useTranslate } from "ra-core";
import { IconAction } from "@/components/atomic-crm/misc/IconAction";
import { useDensity } from "@/components/admin/data-table-density";

/** A toggle button: pressed means compact rows. */
export const DensityToggle = ({ storeKey }: { storeKey: string }) => {
  const translate = useTranslate();
  const [density, setDensity] = useDensity(storeKey);
  const isCompact = density === "compact";
  return (
    <IconAction
      action="density"
      variant="outline"
      aria-pressed={isCompact}
      filled={isCompact}
      label={translate("crm.common.density_compact")}
      onClick={() => setDensity(isCompact ? "comfortable" : "compact")}
    />
  );
};
