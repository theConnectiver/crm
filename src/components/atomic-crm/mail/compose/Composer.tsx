import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslate } from "ra-core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { IconAction } from "../../misc/IconAction";
import { paneControlFocus } from "../paneFocus";
import { IdentityPicker } from "../identities/IdentityPicker";
import { useIdentities } from "../identities/useIdentities";
import { AttachmentList } from "./AttachmentList";
import {
  createComposeApi,
  type AttachmentRef,
  type ComposeApi,
  type ComposeBody,
  type ComposeLimits,
  type Recipient,
  type ReplyMode,
} from "./composeApi";
import { issueOf, megabytes, type ComposeIssue } from "./composeErrors";
import { quotedBody } from "./quote";
import { RecipientField } from "./RecipientField";
import { RichTextEditor } from "./RichTextEditor";
import { useDraftAutosave } from "./useDraftAutosave";

export type ComposeStart =
  | { kind: "new" }
  | { kind: "draft"; id: string }
  | { kind: "reply"; emailId: string; mode: ReplyMode };

type Fields = Omit<ComposeBody, "identityId" | "draftId" | "reply"> & {
  identityId: string | null;
};

const EMPTY: Fields = {
  identityId: null,
  to: [],
  cc: [],
  bcc: [],
  subject: "",
  html: "",
  attachments: [],
};

const defaultApi = createComposeApi();

/** Loads what the start asks for (nothing for a new message), then shows the form. */
export const Composer = ({
  accountId,
  start: requested,
  api = defaultApi,
  onDraftSaved,
  onSent,
  onClose,
  autosaveDelayMs,
}: {
  accountId: string;
  start: ComposeStart;
  api?: ComposeApi;
  /** Pause after the last change before the draft is saved (1.5 s by default). */
  autosaveDelayMs?: number;
  /** Called with the draft's id each time it is saved: put it in the address so a reload reopens it. */
  onDraftSaved?: (draftId: string) => void;
  /** When given, called once the message is sent, instead of the composer's own "sent" panel. */
  onSent?: () => void;
  onClose: () => void;
}) => {
  const translate = useTranslate();
  const locale = useLocale();
  // Fixed for the life of this composer: the address changes once a draft is saved.
  const [start] = useState(requested);
  const { identities, limits, isPending, isError } = useIdentities(
    accountId,
    api,
  );
  const [loaded, setLoaded] = useState<
    { fields: Fields; draftId?: string } | "failed" | null
  >(start.kind === "new" ? { fields: EMPTY } : null);

  useEffect(() => {
    if (start.kind === "new") return;
    let alive = true;
    const load =
      start.kind === "draft"
        ? api.readDraft(accountId, start.id).then((d) => ({
            fields: {
              identityId: d.identityId,
              to: d.to,
              cc: d.cc,
              bcc: d.bcc,
              subject: d.subject,
              html: d.html,
              attachments: d.attachments,
            },
            draftId: d.id,
          }))
        : api.replyPrefill(accountId, start.emailId, start.mode).then((p) => ({
            fields: {
              identityId: p.identityId,
              to: p.to,
              cc: p.cc,
              bcc: [],
              subject: p.subject,
              html: quotedBody(
                p,
                (key, params) =>
                  translate(`crm.mail_compose.quote.${key}`, params),
                locale,
              ),
              attachments: p.attachments,
            },
          }));
    load.then(
      (value) => alive && setLoaded(value),
      () => alive && setLoaded("failed"),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, api]);

  if (loaded === "failed" || isError) {
    return (
      <p role="alert" className="px-4 py-2 text-sm text-destructive">
        {translate("crm.mail_compose.errors.load")}
      </p>
    );
  }
  if (loaded === null || isPending || !limits || identities.length === 0) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {translate("crm.mail_compose.loading")}
      </p>
    );
  }
  return (
    <ComposerForm
      accountId={accountId}
      api={api}
      identities={identities}
      limits={limits}
      initial={loaded.fields}
      initialDraftId={loaded.draftId}
      reply={
        start.kind === "reply"
          ? { emailId: start.emailId, mode: start.mode }
          : undefined
      }
      onDraftSaved={onDraftSaved}
      onSent={onSent}
      onClose={onClose}
      autosaveDelayMs={autosaveDelayMs}
    />
  );
};

const ComposerForm = ({
  accountId,
  api,
  identities,
  limits,
  initial,
  initialDraftId,
  reply,
  onDraftSaved,
  onSent,
  onClose,
  autosaveDelayMs,
}: {
  accountId: string;
  api: ComposeApi;
  identities: ReturnType<typeof useIdentities>["identities"];
  limits: ComposeLimits;
  initial: Fields;
  initialDraftId: string | undefined;
  reply: { emailId: string; mode: ReplyMode } | undefined;
  onDraftSaved?: (draftId: string) => void;
  onSent?: () => void;
  onClose: () => void;
  autosaveDelayMs?: number;
}) => {
  const translate = useTranslate();
  const client = useQueryClient();
  const [fields, setFields] = useState<Fields>({
    ...initial,
    identityId: initial.identityId ?? identities[0]!.id,
  });
  const [showCc, setShowCc] = useState(initial.cc.length > 0);
  const [showBcc, setShowBcc] = useState(initial.bcc.length > 0);
  const [uploading, setUploading] = useState<string[]>([]);
  const [issue, setIssue] = useState<ComposeIssue | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const body = useMemo<ComposeBody>(
    () => ({
      ...fields,
      identityId: fields.identityId!,
      ...(reply ? { reply } : {}),
    }),
    [fields, reply],
  );
  const baseline = useMemo<ComposeBody>(
    () => ({
      ...initial,
      identityId: initial.identityId ?? identities[0]!.id,
      ...(reply ? { reply } : {}),
    }),
    // The baseline is the loaded state, fixed for this composer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const save = useCallback(
    (b: ComposeBody) => api.saveDraft(accountId, b),
    [api, accountId],
  );
  const { status, flush, touch } = useDraftAutosave({
    body,
    baseline,
    initialDraftId,
    save,
    onSaved: onDraftSaved,
    delayMs: autosaveDelayMs,
  });

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => {
    touch();
    setFields((f) => ({ ...f, [key]: value }));
  };
  const search = useCallback(
    (q: string) => api.suggest(accountId, q),
    [api, accountId],
  );

  const addFiles = async (picked: File[]) => {
    setIssue(null);
    for (const file of picked) {
      const total = fields.attachments.reduce((sum, a) => sum + a.size, 0);
      if (file.size > limits.attachmentMaxBytes) {
        setIssue({
          key: "too_large",
          params: { max: megabytes(limits.attachmentMaxBytes) },
        });
        continue;
      }
      if (total + file.size > limits.attachmentMaxBytes) {
        setIssue({
          key: "total_too_large",
          params: { max: megabytes(limits.attachmentMaxBytes) },
        });
        continue;
      }
      if (fields.attachments.length >= limits.maxAttachments) {
        setIssue({
          key: "too_many_attachments",
          params: { max: limits.maxAttachments },
        });
        continue;
      }
      setUploading((names) => [...names, file.name]);
      try {
        const ref: AttachmentRef = await api.upload(accountId, file);
        touch();
        setFields((f) => ({ ...f, attachments: [...f.attachments, ref] }));
      } catch (error) {
        setIssue(issueOf(error, limits));
      } finally {
        setUploading((names) => names.filter((n) => n !== file.name));
      }
    }
  };

  const send = async () => {
    setIssue(null);
    setSending(true);
    try {
      const id = await flush();
      await api.send(accountId, { ...body, ...(id ? { draftId: id } : {}) });
      await client.invalidateQueries({ queryKey: ["mail", accountId] });
      if (onSent) onSent();
      else setSent(true);
    } catch (error) {
      setIssue(issueOf(error, limits));
    } finally {
      setSending(false);
    }
  };

  const close = async () => {
    await flush();
    onClose();
  };

  if (sent) {
    return (
      <div className="flex items-center justify-between gap-4">
        <p role="status" className="text-sm">
          {translate("crm.mail_compose.sent")}
        </p>
        <IconAction
          action="composerClose"
          label={translate("crm.mail_compose.close")}
          className={paneControlFocus}
          onClick={onClose}
        />
      </div>
    );
  }

  const recipient = (
    key: "to" | "cc" | "bcc",
  ): { label: string; value: Recipient[] } => ({
    label: translate(`crm.mail_compose.${key}`),
    value: fields[key],
  });

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      aria-label={translate("crm.mail_compose.title")}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          void close();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <IdentityPicker
        identities={identities}
        value={fields.identityId!}
        onChange={(id) => set("identityId", id)}
      />
      <RecipientField
        {...recipient("to")}
        onChange={(next) => set("to", next)}
        search={search}
      />
      {showCc && (
        <RecipientField
          {...recipient("cc")}
          onChange={(next) => set("cc", next)}
          search={search}
        />
      )}
      {showBcc && (
        <RecipientField
          {...recipient("bcc")}
          onChange={(next) => set("bcc", next)}
          search={search}
        />
      )}
      <div className="flex gap-1 border-b px-3 py-1">
        <span
          className="inline-flex"
          title={
            showCc && fields.cc.length > 0
              ? translate("crm.mail_compose.locked_cc")
              : undefined
          }
        >
          <IconAction
            action="showCc"
            label={translate("crm.mail_compose.show_cc")}
            aria-pressed={showCc}
            disabled={showCc && fields.cc.length > 0}
            className={paneControlFocus}
            onClick={() => setShowCc((on) => !on)}
          />
        </span>
        <span
          className="inline-flex"
          title={
            showBcc && fields.bcc.length > 0
              ? translate("crm.mail_compose.locked_bcc")
              : undefined
          }
        >
          <IconAction
            action="showBcc"
            label={translate("crm.mail_compose.show_bcc")}
            aria-pressed={showBcc}
            disabled={showBcc && fields.bcc.length > 0}
            className={paneControlFocus}
            onClick={() => setShowBcc((on) => !on)}
          />
        </span>
      </div>
      <input
        aria-label={translate("crm.mail_compose.subject")}
        placeholder={translate("crm.mail_compose.subject")}
        className="min-h-11 w-full min-w-0 truncate border-b bg-transparent px-4 text-sm outline-none focus-visible:underline"
        title={fields.subject || undefined}
        value={fields.subject}
        onChange={(event) => set("subject", event.target.value)}
      />
      <RichTextEditor
        label={translate("crm.mail_compose.body")}
        initialHtml={initial.html}
        onChange={(html) => set("html", html)}
      />
      <AttachmentList
        files={fields.attachments}
        uploading={uploading}
        onPick={(picked) => void addFiles(picked)}
        onRemove={(blobId) =>
          set(
            "attachments",
            fields.attachments.filter((a) => a.blobId !== blobId),
          )
        }
      />
      {issue && (
        <p role="alert" className="px-4 py-2 text-sm text-destructive">
          {translate(`crm.mail_compose.errors.${issue.key}`, issue.params)}
        </p>
      )}
      <div className="mt-auto flex items-center justify-between gap-3 border-t py-3 pr-[max(1rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))]">
        <p role="status" className="text-sm text-muted-foreground">
          {status === "idle"
            ? ""
            : translate(`crm.mail_compose.draft.${status}`)}
        </p>
        <div className="flex gap-2">
          <IconAction
            action="composerClose"
            label={translate("crm.mail_compose.close")}
            className={paneControlFocus}
            onClick={() => void close()}
          />
          <IconAction
            action="send"
            type="submit"
            variant="default"
            label={translate(
              sending ? "crm.mail_compose.sending" : "crm.mail_compose.send",
            )}
            className={paneControlFocus}
            disabled={sending || uploading.length > 0}
          />
        </div>
      </div>
    </form>
  );
};
