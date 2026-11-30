import { useCallback, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { createComposeApi, type ComposeApi } from "./composeApi";
import { composeParam, parseComposeParam } from "./composeParam";
import { Composer } from "./Composer";

const defaultApi = createComposeApi();

/**
 * Shows the composer when the address says so (`?compose=new`, `draft:<id>`,
 * `reply:<mode>:<id>`). Once a draft is saved the address names it, so a
 * reload reopens that draft; closing or sending drops the parameter.
 */
export const ComposeHost = ({
  accountId,
  api = defaultApi,
  autosaveDelayMs,
}: {
  accountId: string;
  api?: ComposeApi;
  autosaveDelayMs?: number;
}) => {
  const [params, setParams] = useSearchParams();
  const raw = params.get("compose");
  const start = parseComposeParam(raw);
  // The address this host wrote itself (a saved draft) is not a request for another composer.
  const written = useRef<string | null>(null);
  const seen = useRef(raw);
  const [session, setSession] = useState(0);
  if (raw !== seen.current) {
    seen.current = raw;
    if (raw !== written.current) setSession((s) => s + 1);
  }

  const write = useCallback(
    (value: string | null) => {
      written.current = value;
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          if (value === null) next.delete("compose");
          else next.set("compose", value);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  if (!start) return null;
  return (
    <Composer
      key={session}
      accountId={accountId}
      start={start}
      api={api}
      autosaveDelayMs={autosaveDelayMs}
      onDraftSaved={(id) => write(composeParam.draft(id))}
      onClose={() => write(null)}
    />
  );
};
