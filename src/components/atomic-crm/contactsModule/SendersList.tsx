import { useCreate, useNotify, useTranslate } from "ra-core";
import { Button } from "@/components/ui/button";
import { Avatar } from "./Avatar";
import { splitSenderName } from "./contactName";
import type { Sender } from "./useUnknownSenders";

export const SendersList = ({ senders }: { senders: Sender[] }) => {
  const translate = useTranslate();
  const notify = useNotify();
  const [create, { isPending }] = useCreate();

  const add = (sender: Sender) =>
    create(
      "contacts",
      {
        data: {
          ...splitSenderName(sender),
          email_jsonb: [{ email: sender.email, type: "Work" }],
          phone_jsonb: [],
        },
      },
      {
        onSuccess: () => notify("crm.contacts_module.added"),
        onError: () =>
          notify("crm.contacts_module.add_error", { type: "error" }),
      },
    );

  if (senders.length === 0) {
    return (
      <p
        role="status"
        className="p-10 text-center text-[13px] text-muted-foreground"
      >
        {translate("crm.contacts_module.senders_empty")}
      </p>
    );
  }
  return (
    <ul
      aria-label={translate("crm.contacts_module.senders_list")}
      className="overflow-y-auto"
    >
      {senders.map((sender) => {
        const label = sender.name?.trim() || sender.email;
        return (
          <li
            key={sender.email}
            className="flex items-center gap-3 px-4 py-2.5 border-b"
          >
            <Avatar name={label} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{label}</div>
              {sender.name?.trim() && (
                <div className="truncate text-sm text-muted-foreground">
                  {sender.email}
                </div>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              aria-label={translate("crm.contacts_module.add_named", {
                name: label,
              })}
              onClick={() => void add(sender)}
            >
              {translate("crm.contacts_module.add")}
            </Button>
          </li>
        );
      })}
    </ul>
  );
};
