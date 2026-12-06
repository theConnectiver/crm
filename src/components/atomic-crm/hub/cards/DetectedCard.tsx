import {
  HttpError,
  useAddUndoableMutation,
  useGetIdentity,
  useLocaleState,
  useNotify,
  useTranslate,
} from "ra-core";
import { useRef, useState } from "react";

import {
  createAppointmentsApi,
  type AppointmentsApi,
} from "../../calendar/editor/appointmentsApi";
import { appointmentPrefill } from "../../calendar/editor/appointmentPrefill";
import {
  ownAccountId,
  useMailAccounts,
} from "../../mail/mailbox-switch/useMailAccounts";
import type { ReaderApi } from "../../mail/reader/readerApi";
import { IconAction } from "../../misc/IconAction";
import type { CardProps, OtherItem } from "../timeline/timelineApi";
import { cleanSubject, formatParisWhen } from "./appointmentFormat";
import { createDetectedApi, type DetectedApi } from "./detectedApi";
import { RecordCard } from "./RecordCard";
import { asText } from "./recordFields";

const defaultApi = createDetectedApi();
const defaultAppointmentsApi = createAppointmentsApi();

/** How long the « Annuler » notice of a removal or a dismissal stays on screen. */
const UNDO_NOTICE_MS = 6000;

type Phase = "idle" | "kept" | "added";

/**
 * An appointment the intake found in a mail of the contact. Inserted by the
 * server on its own: « Ajouté automatiquement », one icon « Annuler ». The
 * click hides the card and opens a notice with an « Annuler » action; the
 * event is removed only when that notice closes (an event the user edited is
 * kept and the server says so). Only suggested: « Rendez-vous détecté »,
 * « Ajouter à l’agenda » (the INT-7 path, nothing is created without the tap)
 * and « Ignorer » (same notice pattern). Only the detected items of the
 * timeline reach it.
 */
export const DetectedCard = ({
  item,
  reader,
  api = defaultApi,
  appointmentsApi = defaultAppointmentsApi,
}: CardProps & {
  api?: DetectedApi;
  appointmentsApi?: Pick<AppointmentsApi, "create">;
}) =>
  item.kind === "detected" ? (
    <DetectedCardView
      item={item}
      reader={reader}
      api={api}
      appointmentsApi={appointmentsApi}
    />
  ) : null;

const DetectedCardView = ({
  item,
  reader,
  api,
  appointmentsApi,
}: {
  item: OtherItem;
  reader: ReaderApi;
  api: DetectedApi;
  appointmentsApi: Pick<AppointmentsApi, "create">;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const addUndoable = useAddUndoableMutation();
  const [locale = "en"] = useLocaleState();
  const { data: identity } = useGetIdentity();
  const { accounts } = useMailAccounts();
  const accountId = ownAccountId(accounts, identity?.id);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");

  if (hidden) return null;

  const inserted = item.action === "inserted";
  const logId = typeof item.logId === "number" ? item.logId : null;
  const fallback = translate("crm.hub.cards.detected_default_title");
  const title = cleanSubject(asText(item.subject) ?? "") || fallback;
  const when = formatParisWhen(
    typeof item.start === "number" ? item.start : item.ts,
    locale,
  );

  /**
   * Hides the card, then runs `work` only when the notice closes without a tap
   * on its « Annuler » action. A failure brings the card back.
   */
  const afterNotice = (
    message: string,
    work: () => Promise<void>,
    onError: (error: unknown) => void,
  ) => {
    setHidden(true);
    setFailed(false);
    addUndoable(({ isUndo }) => {
      if (isUndo) {
        setHidden(false);
        return;
      }
      void work().catch((error: unknown) => {
        setHidden(false);
        onError(error);
      });
    });
    notify(message, { undoable: true, autoHideDuration: UNDO_NOTICE_MS });
  };

  const undo = () => {
    if (logId === null) return;
    afterNotice(
      "crm.hub.cards.insertion_removed",
      () => api.undo(logId),
      (error) => {
        if (error instanceof HttpError && error.status === 409) {
          setPhase("kept");
          return;
        }
        setFailed(true);
      },
    );
  };

  const dismiss = () => {
    if (!accountId) {
      setFailed(true);
      return;
    }
    afterNotice(
      "crm.hub.cards.detected_dismissed",
      () => reader.setOutcome(accountId, item.id, { action: "dismissed" }),
      () => setFailed(true),
    );
  };

  const add = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      if (!accountId) throw new Error("no mail account");
      const { candidates } = await reader.getAppointments(accountId, item.id);
      const candidate = candidates[0];
      if (!candidate) throw new Error("no appointment left to add");
      const message = await reader.getContent(accountId, item.id, {
        showImages: false,
      });
      const appointment = await appointmentsApi.create(
        accountId,
        appointmentPrefill(candidate, message, fallback),
      );
      // Best effort: the event exists even if its record is lost.
      await reader
        .setOutcome(accountId, item.id, {
          action: "inserted",
          eventId: appointment.uid,
        })
        .catch(() => undefined);
      setPhase("added");
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <RecordCard
      label={translate(
        inserted
          ? "crm.hub.cards.detected_label_inserted"
          : "crm.hub.cards.detected_label_suggested",
        { title, when },
      )}
    >
      <div className="min-w-0 flex-1 py-2.5 md:py-1.5">
        <div className="text-xs font-medium text-muted-foreground">
          {translate(
            inserted
              ? "crm.hub.cards.detected_inserted_title"
              : "crm.hub.cards.detected_suggested_title",
          )}
        </div>
        <div className="break-words font-medium">{title}</div>
        <div className="break-words text-muted-foreground">{when}</div>
        {phase === "added" ? (
          <p role="status" className="text-muted-foreground">
            {translate("crm.hub.cards.detected_added")}
          </p>
        ) : null}
        {phase === "kept" ? (
          <p role="alert" className="text-destructive">
            {translate("crm.hub.cards.detected_kept")}
          </p>
        ) : null}
        {failed ? (
          <p role="alert" className="text-destructive">
            {translate("crm.hub.cards.detected_error")}
          </p>
        ) : null}
      </div>
      {phase === "idle" ? (
        inserted ? (
          logId !== null ? (
            <IconAction
              action="cancelAppointment"
              label={translate("crm.hub.cards.insertion_undo")}
              onClick={undo}
            />
          ) : null
        ) : (
          <div className="flex shrink-0 items-start">
            <IconAction
              action="createAppointment"
              label={translate("crm.hub.cards.detected_add")}
              disabled={busy}
              onClick={() => void add()}
            />
            <IconAction
              action="dismissSuggestion"
              label={translate("crm.hub.cards.detected_dismiss")}
              onClick={dismiss}
            />
          </div>
        )
      ) : null}
    </RecordCard>
  );
};
