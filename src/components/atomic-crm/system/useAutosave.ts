import { useNotify } from "ra-core";
import { useRef, useState } from "react";

import { useFailureText } from "./hooks";

const pick = <T extends object>(source: T, keys: (keyof T)[]): Partial<T> =>
  Object.fromEntries(keys.map((key) => [key, source[key]])) as Partial<T>;

/**
 * Autosave of a settings object. `commit(patch)` shows the change at once,
 * sends ONE patch, then shows ONE toast: "Enregistré." on success, the French
 * failure sentence on error (the previous values then come back).
 */
export const useAutosave = <T extends object>(
  initial: T,
  send: (patch: Partial<T>) => Promise<T>,
) => {
  const notify = useNotify();
  const failure = useFailureText();
  const [value, setValue] = useState(initial);
  const latest = useRef(initial);

  const apply = (next: T) => {
    latest.current = next;
    setValue(next);
  };

  const commit = async (patch: Partial<T>) => {
    const before = latest.current;
    const keys = Object.keys(patch) as (keyof T)[];
    apply({ ...before, ...patch });
    try {
      const saved = await send(patch);
      apply({ ...latest.current, ...pick(saved, keys) });
      notify("crm.system.saved", { type: "success" });
    } catch (error) {
      apply({ ...latest.current, ...pick(before, keys) });
      notify(failure(error), { type: "error" });
    }
  };

  return { value, commit };
};
