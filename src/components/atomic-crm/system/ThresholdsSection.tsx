import { useCallback } from "react";

import { SwitchRow } from "@/components/ui/switch-row";

import { ErrorState } from "../misc/ErrorState";
import { Loading, Section } from "./common";
import { useLoad, useSystemText } from "./hooks";
import { StepperRow } from "./StepperRow";
import { useSystemApi, type SpamSettings } from "./systemApi";
import { useAutosave } from "./useAutosave";

const MINUTE_MS = 60_000;
const DEFAULT_GREYLIST_MINUTES = 5;
const GREYLIST_STEP_MINUTES = 5;
const MAX_GREYLIST_MINUTES = 10_080;
const SCORE_STEP = 0.5;
const MAX_SCORE = 100;

const Rows = ({ initial }: { initial: SpamSettings }) => {
  const t = useSystemText();
  const api = useSystemApi();
  const { value, commit } = useAutosave(initial, api.updateSettings);
  const greylistMinutes =
    value.greylistForMs === null
      ? null
      : Math.round(value.greylistForMs / MINUTE_MS);

  return (
    <div className="flex max-w-[720px] flex-col divide-y divide-border">
      <SwitchRow
        label={t("thresholds.enabled", "Spam filter on")}
        checked={value.enabled}
        onCheckedChange={(enabled) => void commit({ enabled })}
      />
      <StepperRow
        label={t("thresholds.spam", "Mark as spam from a score of")}
        value={value.scoreSpam}
        min={0}
        max={MAX_SCORE}
        step={SCORE_STEP}
        onChange={(scoreSpam) => void commit({ scoreSpam })}
      />
      <StepperRow
        label={t("thresholds.reject", "Refuse on reception from a score of")}
        value={value.scoreReject}
        min={0}
        max={MAX_SCORE}
        step={SCORE_STEP}
        onChange={(scoreReject) => void commit({ scoreReject })}
      />
      <StepperRow
        label={t("thresholds.discard", "Discard silently from a score of")}
        value={value.scoreDiscard}
        min={0}
        max={MAX_SCORE}
        step={SCORE_STEP}
        onChange={(scoreDiscard) => void commit({ scoreDiscard })}
      />
      <SwitchRow
        label={t("thresholds.greylist", "Delay unknown senders (greylisting)")}
        checked={greylistMinutes !== null}
        onCheckedChange={(on) =>
          void commit({
            greylistForMs: on ? DEFAULT_GREYLIST_MINUTES * MINUTE_MS : null,
          })
        }
      />
      {greylistMinutes !== null && (
        <StepperRow
          label={t(
            "thresholds.greylist_minutes",
            "Greylisting delay, in minutes",
          )}
          value={greylistMinutes}
          min={1}
          max={MAX_GREYLIST_MINUTES}
          step={GREYLIST_STEP_MINUTES}
          format={(minutes) =>
            t("units.minutes", "%{count} min", { count: String(minutes) })
          }
          onChange={(minutes) =>
            void commit({ greylistForMs: minutes * MINUTE_MS })
          }
        />
      )}
      <SwitchRow
        label={t(
          "thresholds.trust_contacts",
          "Trust senders found in contacts",
        )}
        checked={value.trustContacts}
        onCheckedChange={(trustContacts) => void commit({ trustContacts })}
      />
      <SwitchRow
        label={t("thresholds.trust_replies", "Trust replies to sent messages")}
        checked={value.trustReplies}
        onCheckedChange={(trustReplies) => void commit({ trustReplies })}
      />
    </div>
  );
};

export const ThresholdsSection = () => {
  const t = useSystemText();
  const api = useSystemApi();
  const load = useCallback(() => api.getSettings(), [api]);
  const { data, error, pending, reload } = useLoad(load);
  return (
    <Section first title={t("thresholds.title", "Thresholds")}>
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
