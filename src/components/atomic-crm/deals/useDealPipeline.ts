import { useQuery } from "@tanstack/react-query";
import { useLocaleState, useTranslate } from "ra-core";
import { useMemo } from "react";

import { createHttpClient } from "../providers/http/httpClient";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { DealStage, LabeledValue } from "../types";

type PipelineDef = { id: number };
type StageDef = {
  pipeline_id: number;
  key: string;
  label: string;
  position: number;
};

const http = createHttpClient();

/**
 * Stages of the first pipeline defined in the database (`/api/meta/stages`),
 * in position order. Empty when none is defined or the backend has no such
 * route (the demo provider): the caller then uses the built-in stages.
 */
const fetchDefinedStages = async (): Promise<DealStage[]> => {
  const [pipelines, stages] = await Promise.all([
    http.request<PipelineDef[]>("/api/meta/pipelines"),
    http.request<StageDef[]>("/api/meta/stages"),
  ]);
  if (!Array.isArray(pipelines.data) || !Array.isArray(stages.data)) return [];
  const first = [...pipelines.data].sort((a, b) => a.id - b.id)[0];
  if (!first) return [];
  return stages.data
    .filter((stage) => stage.pipeline_id === first.id)
    .sort((a, b) => a.position - b.position)
    .map((stage) => ({ value: stage.key, label: stage.label }));
};

/**
 * The columns of the board: the stages of the pipeline definition, read again
 * on each page load so a stage added through the API shows up after a refresh.
 * Without a definition, the built-in stages, named in the current language.
 */
export const useDealStages = (): {
  stages: DealStage[];
  isPending: boolean;
} => {
  const { dealStages } = useConfigurationContext();
  const translate = useTranslate();
  const { data, isPending } = useQuery({
    queryKey: ["deal-pipeline", "stages"],
    queryFn: fetchDefinedStages,
    retry: false,
  });
  const stages = useMemo(
    () =>
      data && data.length > 0
        ? data
        : dealStages.map((stage) => ({
            ...stage,
            label: translate(`crm.deals.stages.${stage.value}`, {
              _: stage.label,
            }),
          })),
    [data, dealStages, translate],
  );
  return { stages, isPending };
};

/** Deal categories named in the current language (the configured label is the fallback). */
export const useDealCategories = (): LabeledValue[] => {
  const { dealCategories } = useConfigurationContext();
  const translate = useTranslate();
  return useMemo(
    () =>
      dealCategories.map((category) => ({
        ...category,
        label: translate(`crm.deals.categories.${category.value}`, {
          _: category.label,
        }),
      })),
    [dealCategories, translate],
  );
};

/** Current language and currency, for the amounts of the screens. */
export const useDealMoney = () => {
  const { currency } = useConfigurationContext();
  const [locale = "fr"] = useLocaleState();
  return { currency, locale };
};
