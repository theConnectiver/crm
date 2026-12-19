import { useTranslate } from "ra-core";
import { useState, type ComponentProps } from "react";

import { Confirm } from "@/components/admin/confirm";
import { IconAction } from "./IconAction";

/**
 * Trash icon that asks "Delete?" before running `onConfirm`, for deletions
 * that cannot be undone. `label` names the action (and the dialog).
 */
export const ConfirmDeleteAction = ({
  label,
  onConfirm,
  className,
  variant,
  tone,
}: {
  label: string;
  onConfirm: () => void;
  className?: string;
  variant?: ComponentProps<typeof IconAction>["variant"];
  tone?: ComponentProps<typeof IconAction>["tone"];
}) => {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconAction
        action="trash"
        type="button"
        className={className}
        variant={variant}
        tone={tone}
        label={label}
        onClick={() => setOpen(true)}
      />
      <Confirm
        isOpen={open}
        title={label}
        content={translate("crm.common.confirm_delete")}
        confirmColor="warning"
        onClose={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          onConfirm();
        }}
      />
    </>
  );
};
