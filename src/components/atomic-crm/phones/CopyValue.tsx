import { useTranslate } from "ra-core";
import { toast } from "sonner";

import { IconAction } from "../misc/IconAction";

/**
 * A configuration value and its copy icon. The value goes to the clipboard and
 * a toast says so ("Copié"); a refused clipboard says so too. Render it inside
 * a flex container: it returns the value and the icon side by side.
 */
export const CopyValue = ({
  label,
  value,
}: {
  label: string;
  value: string;
}) => {
  const translate = useTranslate();

  // One toast id per value: a repeated copy replaces the toast already on
  // screen instead of stacking a second "Copié" next to it.
  const toastId = `phone-copy:${value}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.info(translate("crm.phones.copied"), { id: toastId });
    } catch {
      toast.error(translate("crm.phones.copy_value_failed"), { id: toastId });
    }
  };

  return (
    <>
      <code className="font-mono text-sm break-all">{value}</code>
      <IconAction
        action="copy"
        label={translate("crm.phones.copy_named", {
          _: `Copy: ${label}`,
          label,
        })}
        type="button"
        onClick={copy}
      />
    </>
  );
};
