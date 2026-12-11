import { useState } from "react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { IconAction } from "../misc/IconAction";
import type { SettingsApi } from "./settingsApi";
import { useT } from "./text";

/** Kill switch: one confirmed action ends every connected application and API key of the signed-in user. */
export const KillSwitchPanel = ({
  api,
}: {
  api: Pick<SettingsApi, "revokeAllAccess">;
}) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      const { grants, keys } = await api.revokeAllAccess();
      toast.success(t("kill_switch.done", { grants, keys }));
      setOpen(false);
    } catch {
      toast.error(t("kill_switch.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-2 border-t border-border/60 pt-4">
      <h3 className="text-sm font-medium">{t("kill_switch.title")}</h3>
      <p className="text-xs text-muted-foreground">{t("kill_switch.hint")}</p>
      <div>
        <IconAction
          action="revoke"
          tone="danger"
          variant="outline"
          label={t("kill_switch.action")}
          onClick={() => setOpen(true)}
        />
      </div>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("kill_switch.confirm_title")}</DialogTitle>
            <DialogDescription>{t("kill_switch.confirm")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="max-md:flex-col-reverse">
            <IconAction
              action="cancel"
              variant="outline"
              label={t("kill_switch.cancel")}
              disabled={busy}
              onClick={() => setOpen(false)}
            />
            <IconAction
              action="revoke"
              tone="danger"
              variant="outline"
              label={t("kill_switch.action")}
              disabled={busy}
              onClick={() => void confirm()}
            />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};
