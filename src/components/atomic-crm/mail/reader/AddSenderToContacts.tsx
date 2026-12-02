import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useDataProvider,
  useNotify,
  useTranslate,
  type DataProvider,
} from "ra-core";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { contactExistsForEmail } from "../../contactsModule/contactLookup";
import { splitSenderName } from "../../contactsModule/contactName";
import type { ReaderAddress } from "./readerApi";

/**
 * "Add <name> to contacts" under a message. Drawn only once the server says no
 * card holds this exact address; the lookup runs again right before the card is
 * created, and a second click while the first is running does nothing.
 */
export const AddSenderToContacts = ({ sender }: { sender: ReaderAddress }) => {
  const translate = useTranslate();
  const notify = useNotify();
  const dataProvider = useDataProvider<DataProvider>();
  const queryClient = useQueryClient();
  const [added, setAdded] = useState(false);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const email = sender.email.trim().toLowerCase();

  const known = useQuery({
    queryKey: ["contacts-module", "sender-card", email],
    queryFn: () => contactExistsForEmail(dataProvider, email),
    retry: false,
  });
  // Unknown until answered, and unknown on error: never offer a card we cannot rule out.
  if (known.data !== false || added) return null;

  const label = sender.name?.trim() || sender.email;
  const add = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      if (!(await contactExistsForEmail(dataProvider, email))) {
        await dataProvider.create("contacts", {
          data: {
            ...splitSenderName(sender),
            email_jsonb: [{ email: sender.email, type: "Work" }],
            phone_jsonb: [],
          },
        });
        notify("crm.contacts_module.added");
      }
      setAdded(true);
      void queryClient.invalidateQueries({ queryKey: ["contacts"] });
      void queryClient.invalidateQueries({ queryKey: ["contacts-module"] });
    } catch {
      notify("crm.contacts_module.add_error", { type: "error" });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  return (
    <div className="border-t pt-3">
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        className="h-auto min-h-8 max-w-full py-1.5 text-left break-words whitespace-normal max-md:min-h-11"
        onClick={() => void add()}
      >
        {translate("crm.mail_reader.add_contact", { name: label })}
      </Button>
    </div>
  );
};
