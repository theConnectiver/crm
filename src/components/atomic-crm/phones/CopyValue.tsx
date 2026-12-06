import { useNotify, useTranslate } from "ra-core";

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
  const notify = useNotify();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      notify("crm.phones.copied");
    } catch {
      notify("crm.phones.copy_value_failed", { type: "error" });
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
