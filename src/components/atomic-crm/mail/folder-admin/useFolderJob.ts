import { useState } from "react";

const messageOf = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : String(error);

/**
 * Runs one folder operation at once. A refusal (for example Stalwart refusing
 * to delete a folder that still holds messages) is kept to be shown as it came.
 */
export const useFolderJob = (onChanged: () => void) => {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
      onChanged();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error };
};

export type FolderJob = ReturnType<typeof useFolderJob>["run"];
