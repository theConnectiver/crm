import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { useDataProvider, useTranslate } from "ra-core";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "../mail/Checkbox";
import type { MailLinksApi } from "../mail/links/mailLinksApi";
import {
  createReaderApi,
  type ReaderApi,
} from "../mail/reader/readerApi";
import { contactExistsForEmail } from "../contactsModule/contactLookup";
import type { MailRef } from "./mailDeal";
import { dealNameFromSubject } from "./mailDeal";
import { useMailDeal } from "./useMailDeal";

const defaultReaderApi = createReaderApi();

type MailDealDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dealRef: MailRef;
  stage: string;
  reader?: ReaderApi;
  links?: MailLinksApi;
};

/**
 * The one-field dialog that creates a deal from the open mail: its title starts
 * as the cleaned subject, and an unknown sender can get a contact card in the
 * same step. The mail link is stored by `createDealFromMail`.
 */
export const MailDealDialog = ({
  open,
  onOpenChange,
  dealRef,
  stage,
  reader = defaultReaderApi,
  links,
}: MailDealDialogProps) => {
  const translate = useTranslate();
  const dataProvider = useDataProvider();
  const { createDeal, pending } = useMailDeal({ reader, links });
  const inputId = useId();
  const touched = useRef(false);
  const defaultName = translate("crm.mail_reader.deal_default_name");
  const [title, setTitle] = useState("");
  const [createContact, setCreateContact] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { data: message } = useQuery({
    queryKey: [
      "mail",
      dealRef.accountId,
      "content",
      dealRef.messageId,
      false,
    ],
    queryFn: () =>
      reader.getContent(dealRef.accountId, dealRef.messageId, {
        showImages: false,
      }),
    staleTime: 60_000,
    enabled: open,
  });
  const sender = message?.from[0];
  const senderEmail = sender?.email.trim().toLowerCase();
  const { data: contactExists, isPending: contactCheckPending } = useQuery({
    queryKey: ["contacts-module", "sender-card", senderEmail],
    queryFn: () => contactExistsForEmail(dataProvider, senderEmail!),
    retry: false,
    enabled: open && !!senderEmail,
  });

  useEffect(() => {
    if (open) return;
    touched.current = false;
    setCreateContact(true);
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open || touched.current) return;
    setTitle(dealNameFromSubject(message?.subject ?? "", defaultName));
  }, [open, message?.subject, defaultName]);

  const offerContact = !!sender && contactExists === false;
  const senderLabel = sender?.name || sender?.email || "";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = title.trim();
    if (!name || pending) return;
    setError(null);
    const made = await createDeal(dealRef, stage, {
      name,
      createContact: offerContact ? createContact : undefined,
      notifyError: false,
    });
    if (made) onOpenChange(false);
    else setError(translate("crm.mail_reader.deal_error"));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-6">
          <DialogHeader>
            <DialogTitle>
              {translate("resources.deals.action.create")}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor={inputId}>
              {translate("resources.deals.fields.name")}
            </Label>
            <Input
              id={inputId}
              value={title}
              autoFocus
              onChange={(event) => {
                touched.current = true;
                setTitle(event.target.value);
              }}
            />
          </div>
          {offerContact && !contactCheckPending && (
            <Label className="min-h-11 cursor-pointer">
              <Checkbox
                checked={createContact}
                className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                onChange={(event) => setCreateContact(event.target.checked)}
              />
              <span>
                {translate("crm.contacts.action.create")}{" "}
                <span className="font-normal text-muted-foreground">
                  {senderLabel}
                </span>
              </span>
            </Label>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              {translate("crm.mail.folder_menu.cancel")}
            </Button>
            <Button type="submit" disabled={pending || !title.trim()}>
              {translate("resources.deals.action.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
