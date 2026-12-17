import { useRef, useState } from "react";
import {
  useDataProvider,
  useNotify,
  useTranslate,
  type DataProvider,
} from "ra-core";
import { useQueryClient } from "@tanstack/react-query";
import { Inbox } from "lucide-react";
import { EmptyState } from "../misc/EmptyState";
import { InitialsAvatar as Avatar } from "./InitialsAvatar";
import { splitSenderName } from "./contactName";
import { contactExistsForEmail } from "./contactLookup";
import type { Sender } from "./useUnknownSenders";
import { IconAction } from "../misc/IconAction";

export const SendersList = ({ senders }: { senders: Sender[] }) => {
  const translate = useTranslate();
  const notify = useNotify();
  const dataProvider = useDataProvider<DataProvider>();
  const queryClient = useQueryClient();
  // Addresses handled on this screen (added, or already filed) and those in flight.
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const inFlight = useRef(new Set<string>());
  const key = (sender: Sender) => sender.email.toLowerCase();
  const withKey = (set: ReadonlySet<string>, k: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(k);
    else next.delete(k);
    return next;
  };
  const visible = senders.filter((s) => !done.has(key(s)));

  const add = async (sender: Sender) => {
    const k = key(sender);
    if (inFlight.current.has(k) || done.has(k)) return;
    inFlight.current.add(k);
    setPending((p) => withKey(p, k, true));
    try {
      if (!(await contactExistsForEmail(dataProvider, sender.email))) {
        await dataProvider.create("contacts", {
          data: {
            ...splitSenderName(sender),
            email_jsonb: [{ email: sender.email, type: "Work" }],
            phone_jsonb: [],
          },
        });
        notify("crm.contacts_module.added");
      }
      setDone((d) => withKey(d, k, true));
      void queryClient.invalidateQueries({ queryKey: ["contacts"] });
    } catch {
      notify("crm.contacts_module.add_error", { type: "error" });
    } finally {
      inFlight.current.delete(k);
      setPending((p) => withKey(p, k, false));
    }
  };

  if (visible.length === 0) {
    return (
      <div role="status">
        <EmptyState
          icon={Inbox}
          title={translate("crm.contacts_module.senders_empty")}
        />
      </div>
    );
  }
  return (
    <ul
      aria-label={translate("crm.contacts_module.senders_list")}
      className="overflow-y-auto"
    >
      {visible.map((sender) => {
        const label = sender.name?.trim() || sender.email;
        return (
          <li
            key={sender.email}
            className="flex items-center gap-3 px-4 py-2.5 border-b border-border/40 transition-colors hover:bg-brand-soft/60"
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
            <IconAction
              action="addSenderToContacts"
              variant="outline"
              label={translate("crm.contacts_module.add_named", {
                name: label,
              })}
              type="button"
              onClick={() => void add(sender)}
              disabled={pending.has(key(sender))}
            />
          </li>
        );
      })}
    </ul>
  );
};
