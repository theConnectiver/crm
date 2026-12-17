import { useEffect, useState, useSyncExternalStore } from "react";
import { useCreate, useGetOne, useNotify, type Identifier } from "ra-core";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Contact } from "../types";
import { useCallTexts } from "./callResultTexts";
import { CALL_OUTCOMES, type CallOutcome } from "./callOutcomes";

let pendingContactId: Identifier | null = null;
const listeners = new Set<() => void>();

const emit = (next: Identifier | null) => {
  pendingContactId = next;
  listeners.forEach((listener) => listener());
};

/** Ask for the call-result card of a contact; call it when a tel: link is followed. */
const announceCall = (contactId: Identifier | null | undefined) => {
  if (contactId != null) emit(contactId);
};

const dismissCallResult = () => emit(null);

const usePendingCall = (): Identifier | null =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => pendingContactId,
  );

/** Mounted once in the layout: shows the card after a tel: link was followed. */
const CallResultHost = () => {
  const contactId = usePendingCall();
  // A tel: link carrying data-call opens the card.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const id = (event.target as Element)
        .closest?.("a[data-call]")
        ?.getAttribute("data-call");
      if (id) announceCall(Number.isNaN(Number(id)) ? id : Number(id));
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return contactId == null ? null : (
    <CallResultCard key={String(contactId)} contactId={contactId} />
  );
};

const CallResultCard = ({ contactId }: { contactId: Identifier }) => {
  const t = useCallTexts();
  const notify = useNotify();
  const [create, { isPending }] = useCreate();
  const { data: contact } = useGetOne<Contact>("contacts", { id: contactId });
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const [note, setNote] = useState("");
  const [followUp, setFollowUp] = useState("");

  const name = [contact?.first_name, contact?.last_name]
    .filter(Boolean)
    .join(" ");

  const save = async () => {
    if (!outcome) return;
    const label = t(`outcome.${outcome}`);
    const text = note.trim() ? `${label}\n${note.trim()}` : label;
    try {
      await create(
        "contact_notes",
        {
          data: {
            contact_id: contactId,
            text,
            date: new Date().toISOString(),
            status: contact?.status,
          },
        },
        { returnPromise: true },
      );
      if (followUp) {
        await create(
          "tasks",
          {
            data: {
              contact_id: contactId,
              type: "call",
              text: t("follow_up_text"),
              due_date: new Date(followUp).toISOString(),
            },
          },
          { returnPromise: true },
        );
      }
      notify(t("saved"));
      dismissCallResult();
    } catch {
      notify(t("error"), { type: "error" });
    }
  };

  return (
    <section
      role="dialog"
      aria-label={t("title")}
      className="fixed right-4 bottom-[calc(var(--tab-bar-height,0px)+1rem)] z-50 w-[min(24rem,calc(100vw-2rem))] space-y-3 rounded-xl border bg-card p-4 text-card-foreground shadow-lg"
      onKeyDown={(event) => {
        if (event.key === "Escape") dismissCallResult();
      }}
    >
      <h2 className="text-sm font-semibold">
        {t("title")}
        {name ? ` · ${name}` : ""}
      </h2>
      <div
        role="radiogroup"
        aria-label={t("outcome_label")}
        className="grid grid-cols-2 gap-2"
      >
        {CALL_OUTCOMES.map((value) => (
          <Button
            key={value}
            type="button"
            role="radio"
            aria-checked={outcome === value}
            variant={outcome === value ? "default" : "outline"}
            className="min-h-11"
            onClick={() => setOutcome(value)}
          >
            {t(`outcome.${value}`)}
          </Button>
        ))}
      </div>
      <Textarea
        aria-label={t("note")}
        placeholder={t("note")}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        rows={2}
      />
      <label className="flex flex-col gap-1 text-sm">
        {t("follow_up")}
        <input
          type="date"
          className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-[16px] outline-0 focus-visible:outline-2 focus-visible:outline-ring max-md:h-11 md:text-sm"
          value={followUp}
          onChange={(event) => setFollowUp(event.target.value)}
        />
      </label>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={dismissCallResult}>
          {t("dismiss")}
        </Button>
        <Button type="button" disabled={!outcome || isPending} onClick={save}>
          {t("save")}
        </Button>
      </div>
    </section>
  );
};

export default CallResultHost;
