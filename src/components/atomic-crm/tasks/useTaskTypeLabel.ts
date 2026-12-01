import { useTranslate } from "ra-core";

/** Task type label in the current language; falls back to the configured label. */
export const useTaskTypeLabel = () => {
  const translate = useTranslate();
  return (type: { value: string; label: string }) =>
    translate(`resources.tasks.types.${type.value}`, { _: type.label });
};
