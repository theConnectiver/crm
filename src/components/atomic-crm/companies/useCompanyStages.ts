import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "ra-core";
import { useMemo } from "react";

import { createHttpClient } from "../providers/http/httpClient";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { DealStage } from "../types";

type PipelineDef = { id: number };
type StageDef = {
  pipeline_id: number;
  key: string;
  label: string;
  position: number;
};

const http = createHttpClient();

// Stages of the first pipeline defined in the database, in position order.
// Empty when none is defined or the backend has no such route (demo provider).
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

/** Stage labels of the pipeline definition, else the built-in stages. */
export const useCompanyStages = (): DealStage[] => {
  const { dealStages } = useConfigurationContext();
  const translate = useTranslate();
  const { data } = useQuery({
    queryKey: ["company-deal-stages"],
    queryFn: fetchDefinedStages,
    retry: false,
  });
  return useMemo(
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
};
