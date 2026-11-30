export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Format an ISO date for a person; the raw text when it cannot be parsed. */
export const formatDateTime = (iso: string | null): string => {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
};

/** Bytes as "Mo" or "Go" with one decimal at most. */
export const formatBytes = (bytes: number): string => {
  const mo = bytes / 1024 ** 2;
  if (mo < 1024) return `${Math.round(mo * 10) / 10} Mo`;
  return `${Math.round((mo / 1024) * 10) / 10} Go`;
};
