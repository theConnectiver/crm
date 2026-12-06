import { useCallback } from "react";

import { SwitchRow } from "@/components/ui/switch-row";

import { ErrorState } from "../misc/ErrorState";
import { Loading, Section } from "./common";
import { useLoad, useSystemText } from "./hooks";
import { StepperRow } from "./StepperRow";
import { useSystemApi, type SpamLearning } from "./systemApi";
import { useAutosave } from "./useAutosave";

const MAX_RBL_HITS = 100;
const SAMPLES_STEP = 10;
const MIN_SAMPLES = 10;
const MAX_SAMPLES = 10_000;

const Rows = ({ initial }: { initial: SpamLearning }) => {
  const t = useSystemText();
  const api = useSystemApi();
  const { value, commit } = useAutosave(initial, api.updateLearning);

  return (
    <div className="flex max-w-[720px] flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {t(
          "learning.intro",
          "Choose the sources the learning draws its examples from.",
        )}
      </p>
      <div className="flex flex-col divide-y divide-border">
        <SwitchRow
          label={t(
            "learning.ham_card",
            "Learn good mail from senders in contacts",
          )}
          checked={value.learnHamFromCard}
          onCheckedChange={(learnHamFromCard) =>
            void commit({ learnHamFromCard })
          }
        />
        <SwitchRow
          label={t("learning.ham_reply", "Learn good mail from replies")}
          checked={value.learnHamFromReply}
          onCheckedChange={(learnHamFromReply) =>
            void commit({ learnHamFromReply })
          }
        />
        <SwitchRow
          label={t("learning.spam_traps", "Learn spam from trap addresses")}
          checked={value.learnSpamFromTraps}
          onCheckedChange={(learnSpamFromTraps) =>
            void commit({ learnSpamFromTraps })
          }
        />
        <StepperRow
          label={t(
            "learning.spam_rbl",
            "Blocklist hits needed to learn a spam (0 is off)",
          )}
          value={value.learnSpamFromRblHits}
          min={0}
          max={MAX_RBL_HITS}
          step={1}
          onChange={(learnSpamFromRblHits) =>
            void commit({ learnSpamFromRblHits })
          }
        />
        <StepperRow
          label={t("learning.min_ham", "Good messages needed before training")}
          value={value.minHamSamples}
          min={MIN_SAMPLES}
          max={MAX_SAMPLES}
          step={SAMPLES_STEP}
          onChange={(minHamSamples) => void commit({ minHamSamples })}
        />
        <StepperRow
          label={t("learning.min_spam", "Spam messages needed before training")}
          value={value.minSpamSamples}
          min={MIN_SAMPLES}
          max={MAX_SAMPLES}
          step={SAMPLES_STEP}
          onChange={(minSpamSamples) => void commit({ minSpamSamples })}
        />
      </div>
      <p className="text-[13px] text-muted-foreground">
        {t("learning.samples", "Training samples held: %{count}", {
          count: value.samples,
        })}
      </p>
    </div>
  );
};

export const LearningSection = () => {
  const t = useSystemText();
  const api = useSystemApi();
  const load = useCallback(() => api.getLearning(), [api]);
  const { data, error, pending, reload } = useLoad(load);
  return (
    <Section title={t("learning.title", "Learning")}>
      {pending ? (
        <Loading />
      ) : data ? (
        <Rows initial={data} />
      ) : (
        <ErrorState error={error} onRetry={reload} />
      )}
    </Section>
  );
};
