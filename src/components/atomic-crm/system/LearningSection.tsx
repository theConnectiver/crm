import { useCallback, useState, type FormEvent } from "react";

import { CheckField, Failure, Loading, NumberField, Section } from "./common";
import { useLoad, useSystemText } from "./hooks";
import { useSystemApi, type SpamLearning } from "./systemApi";
import { IconAction } from "../misc/IconAction";

type Draft = {
  learnHamFromCard: boolean;
  learnHamFromReply: boolean;
  learnSpamFromTraps: boolean;
  learnSpamFromRblHits: string;
  minHamSamples: string;
  minSpamSamples: string;
};

const toDraft = (l: SpamLearning): Draft => ({
  learnHamFromCard: l.learnHamFromCard,
  learnHamFromReply: l.learnHamFromReply,
  learnSpamFromTraps: l.learnSpamFromTraps,
  learnSpamFromRblHits: String(l.learnSpamFromRblHits),
  minHamSamples: String(l.minHamSamples),
  minSpamSamples: String(l.minSpamSamples),
});

const whole = (value: string) =>
  value.trim() !== "" && Number.isInteger(Number(value))
    ? Number(value)
    : undefined;

const Form = ({ initial }: { initial: SpamLearning }) => {
  const t = useSystemText();
  const api = useSystemApi();
  const [draft, setDraft] = useState(() => toDraft(initial));
  const [samples, setSamples] = useState(initial.samples);
  const [state, setState] = useState<"idle" | "saved" | "invalid">("idle");
  const [error, setError] = useState<unknown>();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setState("idle");
    setDraft((d) => ({ ...d, [key]: value }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    const rbl = whole(draft.learnSpamFromRblHits);
    const ham = whole(draft.minHamSamples);
    const spam = whole(draft.minSpamSamples);
    if (rbl === undefined || ham === undefined || spam === undefined) {
      return setState("invalid");
    }
    try {
      const saved = await api.updateLearning({
        learnHamFromCard: draft.learnHamFromCard,
        learnHamFromReply: draft.learnHamFromReply,
        learnSpamFromTraps: draft.learnSpamFromTraps,
        learnSpamFromRblHits: rbl,
        minHamSamples: ham,
        minSpamSamples: spam,
      });
      setDraft(toDraft(saved));
      setSamples(saved.samples);
      setState("saved");
    } catch (failure) {
      setState("idle");
      setError(failure);
    }
  };

  return (
    <form onSubmit={submit} className="flex max-w-[620px] flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {t(
          "learning.intro",
          "Choose the sources the learning draws its examples from.",
        )}
      </p>
      <CheckField
        label={t(
          "learning.ham_card",
          "Learn good mail from senders in contacts",
        )}
        checked={draft.learnHamFromCard}
        onChange={(v) => set("learnHamFromCard", v)}
      />
      <CheckField
        label={t("learning.ham_reply", "Learn good mail from replies")}
        checked={draft.learnHamFromReply}
        onChange={(v) => set("learnHamFromReply", v)}
      />
      <CheckField
        label={t("learning.spam_traps", "Learn spam from trap addresses")}
        checked={draft.learnSpamFromTraps}
        onChange={(v) => set("learnSpamFromTraps", v)}
      />
      <NumberField
        label={t(
          "learning.spam_rbl",
          "Blocklist hits needed to learn a spam (0 is off)",
        )}
        value={draft.learnSpamFromRblHits}
        onChange={(v) => set("learnSpamFromRblHits", v)}
      />
      <NumberField
        label={t("learning.min_ham", "Good messages needed before training")}
        value={draft.minHamSamples}
        onChange={(v) => set("minHamSamples", v)}
      />
      <NumberField
        label={t("learning.min_spam", "Spam messages needed before training")}
        value={draft.minSpamSamples}
        onChange={(v) => set("minSpamSamples", v)}
      />
      <p className="text-[13px] text-muted-foreground">
        {t("learning.samples", "Training samples held: %{count}", {
          count: samples,
        })}
      </p>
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

export const LearningSection = () => {
  const t = useSystemText();
  const api = useSystemApi();
  const load = useCallback(() => api.getLearning(), [api]);
  const { data, error, pending } = useLoad(load);
  return (
    <Section title={t("learning.title", "Learning")}>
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
