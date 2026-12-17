// Texts of the call-result card, kept with the card (loaded lazily) so the
// entry chunk stays small. Same en/fr catalogues as the rest of the app.
import { useLocaleState } from "ra-core";

const en = {
  title: "Call result",
  outcome_label: "Outcome",
  outcome: {
    answered: "Answered",
    no_answer: "No answer",
    voicemail: "Voicemail",
    wrong_number: "Wrong number",
  },
  note: "Short note (optional)",
  follow_up: "Follow-up call on (optional)",
  follow_up_text: "Call back",
  save: "Save",
  dismiss: "Dismiss",
  saved: "Call logged",
  error: "Could not save the call result",
};

const fr = {
  title: "Résultat de l'appel",
  outcome_label: "Issue",
  outcome: {
    answered: "Réponse",
    no_answer: "Sans réponse",
    voicemail: "Messagerie",
    wrong_number: "Mauvais numéro",
  },
  note: "Courte note (facultatif)",
  follow_up: "Rappeler le (facultatif)",
  follow_up_text: "Rappeler",
  save: "Enregistrer",
  dismiss: "Ignorer",
  saved: "Appel enregistré",
  error: "Impossible d'enregistrer le résultat de l'appel",
};

type Texts = typeof en;

/** Translator for the card: `t("title")`, `t("outcome.answered")`. */
export const useCallTexts = () => {
  const [locale] = useLocaleState();
  const texts: Texts = locale.startsWith("fr") ? fr : en;
  return (key: string): string =>
    key
      .split(".")
      .reduce<unknown>(
        (node, part) => (node as Record<string, unknown>)[part],
        texts,
      ) as string;
};
