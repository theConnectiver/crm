import { useNavigate, useTranslate } from "ra-core";

import { IconAction } from "@/components/atomic-crm/misc/IconAction";

/** Leaves the form: an icon button named by the tooltip and the accessible name. */
export function CancelButton(
  props: Omit<React.ComponentProps<typeof IconAction>, "action" | "label">,
) {
  const navigate = useNavigate();
  const translate = useTranslate();
  return (
    <IconAction
      action="cancel"
      label={translate("ra.action.cancel", { _: "Cancel" })}
      onClick={() => navigate(-1)}
      {...props}
    />
  );
}
