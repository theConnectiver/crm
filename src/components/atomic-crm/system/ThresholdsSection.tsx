import { useCallback, useState, type FormEvent } from "react";

import { CheckField, Failure, Loading, NumberField, Section } from "./common";
import { useLoad, useSystemText } from "./hooks";
import { useSystemApi, type SpamSettings } from "./systemApi";
import { IconAction } from "../misc/IconAction";

const MINUTE_MS = 60_000;

type Draft = {
  enabled: boolean;
  scoreSpam: string;
  scoreReject: string;
  scoreDiscard: string;
  greylist: boolean;
  greylistMinutes: string;
  trustContacts: boolean;
  trustReplies: boolean;
};

const toDraft = (s: SpamSettings): Draft => ({
  enabled: s.enabled,
  scoreSpam: String(s.scoreSpam),
  scoreReject: String(s.scoreReject),
  scoreDiscard: String(s.scoreDiscard),
  greylist: s.greylistForMs !== null,
  greylistMinutes: String(Math.round((s.greylistForMs ?? 0) / MINUTE_MS) || 1),
  trustContacts: s.trustContacts,
  trustReplies: s.trustReplies,
});

const toPatch = (d: Draft): SpamSettings | undefined => {
  const numbers = [d.scoreSpam, d.scoreReject, d.scoreDiscard].map(Number);
  const minutes = Number(d.greylistMinutes);
  if (
    [d.scoreSpam, d.scoreReject, d.scoreDiscard].some((v) => v.trim() === "") ||
    numbers.some(Number.isNaN) ||
    (d.greylist && !(minutes >= 0))
  ) {
    return undefined;
  }
  return {
    enabled: d.enabled,
    scoreSpam: numbers[0]!,
    scoreReject: numbers[1]!,
    scoreDiscard: numbers[2]!,
    greylistForMs: d.greylist ? Math.round(minutes * MINUTE_MS) : null,
    trustContacts: d.trustContacts,
    trustReplies: d.trustReplies,
  };
};

const Form = ({ initial }: { initial: SpamSettings }) => {
  const t = useSystemText();
  const api = useSystemApi();
  const [draft, setDraft] = useState(() => toDraft(initial));
  const [state, setState] = useState<"idle" | "saved" | "invalid">("idle");
  const [error, setError] = useState<unknown>();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setState("idle");
    setDraft((d) => ({ ...d, [key]: value }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    const patch = toPatch(draft);
    if (!patch) return setState("invalid");
    try {
      setDraft(toDraft(await api.updateSettings(patch)));
      setState("saved");
    } catch (failure) {
      setState("idle");
      setError(failure);
    }
  };

  return (
    <form onSubmit={submit} className="flex max-w-[620px] flex-col gap-3">
      <CheckField
        label={t("thresholds.enabled", "Spam filter on")}
        checked={draft.enabled}
        onChange={(v) => set("enabled", v)}
      />
      <NumberField
        label={t("thresholds.spam", "Mark as spam from a score of")}
        value={draft.scoreSpam}
        step={0.5}
        onChange={(v) => set("scoreSpam", v)}
      />
      <NumberField
        label={t("thresholds.reject", "Refuse on reception from a score of")}
        value={draft.scoreReject}
        step={0.5}
        onChange={(v) => set("scoreReject", v)}
      />
      <NumberField
        label={t("thresholds.discard", "Discard silently from a score of")}
        value={draft.scoreDiscard}
        step={0.5}
        onChange={(v) => set("scoreDiscard", v)}
      />
      <CheckField
        label={t("thresholds.greylist", "Delay unknown senders (greylisting)")}
        checked={draft.greylist}
        onChange={(v) => set("greylist", v)}
      />
      {draft.greylist && (
        <NumberField
          label={t(
            "thresholds.greylist_minutes",
            "Greylisting delay, in minutes",
          )}
          value={draft.greylistMinutes}
          onChange={(v) => set("greylistMinutes", v)}
        />
      )}
      <CheckField
        label={t(
          "thresholds.trust_contacts",
          "Trust senders found in contacts",
        )}
        checked={draft.trustContacts}
        onChange={(v) => set("trustContacts", v)}
      />
      <CheckField
        label={t("thresholds.trust_replies", "Trust replies to sent messages")}
        checked={draft.trustReplies}
        onChange={(v) => set("trustReplies", v)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <IconAction
          action="save"
          variant="default"
          label={t("save", "Save")}
          type="submit"
        />
        {state === "saved" && (
          <span role="status" className="text-[13px] text-muted-foreground">
            {t("saved", "Saved.")}
          </span>
        )}
        {state === "invalid" && (
          <span role="alert" className="text-[13px] text-error">
            {t("invalid", "Check the values.")}
          </span>
        )}
      </div>
      {error !== undefined && <Failure error={error} />}
    </form>
  );
};

export const ThresholdsSection = () => {
  const t = useSystemText();
  const api = useSystemApi();
  const load = useCallback(() => api.getSettings(), [api]);
  const { data, error, pending } = useLoad(load);
  return (
    <Section first title={t("thresholds.title", "Thresholds")}>
      {pending ? (
        <Loading />
      ) : data ? (
        <Form initial={data} />
      ) : (
        <Failure error={error} />
      )}
    </Section>
  );
};
