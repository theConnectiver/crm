import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "ra-core";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";

import { useIsMobile } from "@/hooks/use-mobile";
import { IconAction } from "../../misc/IconAction";
import { AttachmentChips } from "../../mail/compose/AttachmentList";
import {
  createComposeApi,
  type AttachmentRef,
  type ComposeApi,
  type ComposeBody,
  type ComposeLimits,
  type Identity,
} from "../../mail/compose/composeApi";
import type { ComposeIssue } from "../../mail/compose/composeErrors";
import { useAttachmentUpload } from "../../mail/compose/useAttachmentUpload";
import { useDraftAutosave } from "../../mail/compose/useDraftAutosave";
import { useIdentities } from "../../mail/identities/useIdentities";
import { paneControlFocus } from "../../mail/paneFocus";
import { htmlToPlain, textToHtml } from "../../settings/text";
import { hubKeys } from "../hubKeys";
import {
  createHubSendApi,
  type ComposeContext,
  type HubSendApi,
} from "./hubSendApi";
import { useHubSend } from "./useHubSend";
import { useKeyboardInset } from "./useKeyboardInset";

const defaultApi = createHubSendApi();
const defaultComposeApi = createComposeApi();

/**
 * The composer docked under the thread of the hub: a recipient chip (the
 * contact's last-used address, a choice when there are several), the subject
 * as an editable chip, a field that grows to six lines and three icons:
 * attach, signature, send. One surface, one focus outline. The draft saves
 * silently; send shows its bubble at once (see `useHubSend`).
 */
export const HubComposer = ({
  accountId,
  contactId,
  contactName,
  api = defaultApi,
  composeApi = defaultComposeApi,
  dropped = [],
  onDroppedHandled,
  autosaveDelayMs,
}: {
  accountId: string;
  contactId: number;
  contactName: string;
  api?: HubSendApi;
  composeApi?: ComposeApi;
  /** Files dropped on the thread: attached once, then `onDroppedHandled`. */
  dropped?: File[];
  onDroppedHandled?: () => void;
  autosaveDelayMs?: number;
}) => {
  const translate = useTranslate();
  const { identities, limits } = useIdentities(accountId, composeApi);
  const context = useQuery({
    queryKey: hubKeys.composeContext(contactId),
    queryFn: () => api.composeContext(contactId),
  });
  // A new form after each send: its draft, subject and recipient start over.
  const [session, setSession] = useState(0);
  if (!limits || identities.length === 0 || !context.data) return null;
  if (context.data.addresses.length === 0) {
    return (
      <p className="border-t py-3 text-sm text-muted-foreground">
        {translate("crm.hub.composer.no_address")}
      </p>
    );
  }
  return (
    <HubComposerForm
      key={session}
      accountId={accountId}
      contactId={contactId}
      contactName={contactName}
      api={api}
      composeApi={composeApi}
      identity={identities[0]!}
      limits={limits}
      context={context.data}
      dropped={dropped}
      onDroppedHandled={onDroppedHandled}
      onSent={() => setSession((n) => n + 1)}
      autosaveDelayMs={autosaveDelayMs}
    />
  );
};

const HubComposerForm = ({
  accountId,
  contactId,
  contactName,
  api,
  composeApi,
  identity,
  limits,
  context,
  dropped,
  onDroppedHandled,
  onSent,
  autosaveDelayMs,
}: {
  accountId: string;
  contactId: number;
  contactName: string;
  api: HubSendApi;
  composeApi: ComposeApi;
  identity: Identity;
  limits: ComposeLimits;
  context: ComposeContext;
  dropped: File[];
  onDroppedHandled?: (() => void) | undefined;
  onSent: () => void;
  autosaveDelayMs?: number | undefined;
}) => {
  const translate = useTranslate();
  const isMobile = useIsMobile();
  const inset = useKeyboardInset();
  const { send } = useHubSend(contactId, api);
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<AttachmentRef[]>([]);
  const [issue, setIssue] = useState<ComposeIssue | null>(null);
  const [chosenAddress, setChosenAddress] = useState<string | null>(null);
  const [editedSubject, setEditedSubject] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const address = chosenAddress ?? context.addresses[0]!.address;
  const subject = editedSubject ?? context.subject;

  const body = useMemo<ComposeBody>(
    () => ({
      identityId: identity.id,
      to: [{ email: address }],
      cc: [],
      bcc: [],
      subject,
      html: textToHtml(text),
      attachments,
    }),
    [identity.id, address, subject, text, attachments],
  );
  const baseline = useMemo<ComposeBody>(
    () => ({ ...body, html: "", subject: "", attachments: [] }),
    // The baseline is the empty message this form started with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const { flush, touch } = useDraftAutosave({
    body,
    baseline,
    initialDraftId: undefined,
    save: (b) => composeApi.saveDraft(accountId, b),
    delayMs: autosaveDelayMs,
  });

  const { uploading, addFiles } = useAttachmentUpload({
    api: composeApi,
    accountId,
    limits,
    attachments,
    onUploaded: (ref) => {
      touch();
      setAttachments((list) => [...list, ref]);
    },
    onIssue: setIssue,
  });

  // The field grows with its text; its max height (6 lines of 1.5 rem plus the padding) stops it.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  useEffect(() => {
    if (dropped.length === 0) return;
    void addFiles(dropped);
    onDroppedHandled?.();
    // Only a new drop matters; `addFiles` is rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropped]);

  const signature = htmlToPlain(identity.signatureHtml);
  const canSend =
    text.trim() !== "" && uploading.length === 0 && address !== "";

  const submit = () => {
    if (!canSend) return;
    send(
      {
        identityId: identity.id,
        addressId: address,
        html: textToHtml(text),
        subject,
        attachments,
        text,
      },
      flush(),
    );
    onSent();
  };

  return (
    <form
      aria-label={translate("crm.hub.composer.label", { name: contactName })}
      data-slot="hub-composer"
      style={
        isMobile && inset > 0
          ? { bottom: 0, transform: `translateY(-${inset}px)` }
          : undefined
      }
      className="sticky bottom-0 z-20 flex min-w-0 flex-col gap-2 rounded-2xl border border-border/60 bg-background p-3 shadow-sm focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ring max-md:bottom-[var(--tab-bar-height,0px)]"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
        <span className="relative inline-flex min-h-8 max-w-full items-center rounded-full border bg-muted px-3 max-md:min-h-11">
          <span className="min-w-0 break-all">
            {translate("crm.hub.composer.to_chip", { address })}
          </span>
          {context.addresses.length > 1 && (
            <select
              aria-label={translate("crm.hub.composer.to")}
              value={address}
              className="absolute -inset-px h-[calc(100%+2px)] w-[calc(100%+2px)] cursor-pointer appearance-none opacity-0"
              onChange={(event: ChangeEvent<HTMLSelectElement>) => {
                touch();
                setChosenAddress(event.target.value);
              }}
            >
              {context.addresses.map((a) => (
                <option key={a.address} value={a.address}>
                  {a.address}
                </option>
              ))}
            </select>
          )}
        </span>
        <input
          aria-label={translate("crm.hub.composer.subject")}
          placeholder={translate("crm.hub.composer.subject")}
          value={subject}
          className="min-h-8 min-w-32 flex-1 truncate rounded-full border bg-muted px-3 text-base outline-none md:text-sm max-md:min-h-11"
          onChange={(event) => {
            touch();
            setEditedSubject(event.target.value);
          }}
        />
      </div>
      <AttachmentChips
        files={attachments}
        uploading={uploading}
        onRemove={(blobId) => {
          touch();
          setAttachments((list) => list.filter((a) => a.blobId !== blobId));
        }}
      />
      {issue && (
        <p role="alert" className="text-sm text-destructive">
          {translate(`crm.mail_compose.errors.${issue.key}`, issue.params)}
        </p>
      )}
      <div className="flex items-end gap-1">
        <textarea
          ref={field}
          rows={1}
          aria-label={translate("crm.hub.composer.field")}
          placeholder={translate("crm.hub.composer.placeholder")}
          value={text}
          className="max-h-[10.25rem] min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-base leading-6 outline-none md:max-h-[9.5rem] md:min-h-8 md:py-1 md:text-sm"
          onChange={(event) => {
            touch();
            setText(event.target.value);
          }}
        />
        <input
          ref={picker}
          type="file"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="hub-attachment-input"
          onChange={(event) => {
            void addFiles([...(event.target.files ?? [])]);
            event.target.value = "";
          }}
        />
        <IconAction
          action="attach"
          label={translate("crm.hub.composer.attach")}
          className={paneControlFocus}
          onClick={() => picker.current?.click()}
        />
        <IconAction
          action="signature"
          label={translate("crm.hub.composer.signature")}
          className={paneControlFocus}
          disabled={signature === "" || text.includes(signature)}
          onClick={() => {
            touch();
            setText((t) => (t === "" ? signature : `${t}\n\n${signature}`));
            field.current?.focus();
          }}
        />
        <IconAction
          action="send"
          type="submit"
          variant="default"
          label={translate("crm.hub.composer.send")}
          className={paneControlFocus}
          disabled={!canSend}
        />
      </div>
    </form>
  );
};
