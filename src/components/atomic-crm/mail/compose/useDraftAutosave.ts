import { useCallback, useEffect, useRef, useState } from "react";
import type { ComposeBody } from "./composeApi";

export type DraftStatus = "idle" | "saving" | "saved" | "failed";

const isBlank = (body: ComposeBody): boolean =>
  body.to.length === 0 &&
  body.cc.length === 0 &&
  body.bcc.length === 0 &&
  body.subject.trim() === "" &&
  body.attachments.length === 0 &&
  body.html.replace(/<[^>]*>/g, "").trim() === "";

/**
 * Saves the draft shortly after the last change and on demand (`flush`).
 * Nothing is saved before the user has edited something (`touch`), so opening
 * a reply and closing it untouched leaves no draft behind. Nothing is saved
 * for an empty message or for a body equal to the one already saved or loaded. Saves never overlap: the next one waits for the
 * running one, and `draftId` follows the server's answer.
 */
export function useDraftAutosave({
  body,
  baseline,
  initialDraftId,
  save,
  onSaved,
  delayMs = 1500,
}: {
  body: ComposeBody;
  /** The body as it was loaded, so opening a message does not rewrite it. */
  baseline: ComposeBody;
  initialDraftId: string | undefined;
  save: (body: ComposeBody) => Promise<{ id: string }>;
  onSaved?: (id: string) => void;
  delayMs?: number;
}) {
  const [status, setStatus] = useState<DraftStatus>("idle");
  const gone = useRef(false);
  const draftId = useRef(initialDraftId);
  const saved = useRef(JSON.stringify({ ...baseline, draftId: undefined }));
  const latest = useRef(body);
  latest.current = body;
  const touched = useRef(false);
  const touch = useCallback(() => {
    touched.current = true;
  }, []);
  const running = useRef<Promise<void>>(Promise.resolve());

  const flush = useCallback((): Promise<string | undefined> => {
    running.current = running.current.then(async () => {
      if (!touched.current) return;
      const current = latest.current;
      const key = JSON.stringify({ ...current, draftId: undefined });
      if (key === saved.current || (isBlank(current) && !draftId.current)) {
        return;
      }
      setStatus("saving");
      try {
        const { id } = await save({ ...current, draftId: draftId.current });
        draftId.current = id;
        saved.current = key;
        setStatus("saved");
        // After unmount the host has already dropped the address: do not write it back.
        if (!gone.current) onSaved?.(id);
      } catch {
        setStatus("failed");
      }
    });
    return running.current.then(() => draftId.current);
  }, [save, onSaved]);

  const serialized = JSON.stringify({ ...body, draftId: undefined });
  useEffect(() => {
    if (!touched.current || serialized === saved.current) return;
    const timer = setTimeout(() => void flush(), delayMs);
    return () => clearTimeout(timer);
  }, [serialized, flush, delayMs]);

  const flushOnLeave = useRef(flush);
  flushOnLeave.current = flush;
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      void flushOnLeave.current();
    };
  }, []);

  return { status, flush, touch };
}
