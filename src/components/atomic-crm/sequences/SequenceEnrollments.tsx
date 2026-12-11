import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslate } from "ra-core";
import { IconAction } from "../misc/IconAction";
import {
  createSequencesApi,
  type EnrollTarget,
  type Enrollment,
  type Sequence,
  type SequencesApi,
} from "./sequencesApi";

const defaultApi = createSequencesApi();
const field =
  "h-10 rounded-md border border-border bg-background px-2 text-sm max-md:h-11";

/** Enroll a contact (or a deal's contact) in a sequence, list the active enrollments, unenroll. */
export const SequenceEnrollments = ({
  target,
  api = defaultApi,
}: {
  target: EnrollTarget;
  api?: SequencesApi;
}) => {
  const translate = useTranslate();
  const locale = useLocale();
  const [sequences, setSequences] = useState<Sequence[]>([]);
  const [items, setItems] = useState<Enrollment[]>([]);
  const [choice, setChoice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(target);

  const load = useCallback(() => {
    api
      .enrollments(JSON.parse(key) as EnrollTarget)
      .then((list) => setItems(list.filter((e) => e.status === "active")))
      .catch(() => setError("load_error"));
  }, [api, key]);
  useEffect(load, [load]);
  useEffect(() => {
    api
      .list()
      .then(setSequences)
      .catch(() => setSequences([]));
  }, [api]);

  const enroll = async () => {
    if (!choice) return;
    setError(null);
    try {
      await api.enroll(Number(choice), target);
      setChoice("");
      load();
    } catch {
      setError("enroll_error");
    }
  };
  const unenroll = async (id: number) => {
    await api.unenroll(id);
    load();
  };
  const date = (at: number) =>
    new Date(at).toLocaleDateString(locale, { dateStyle: "long" });

  return (
    <section
      aria-label={translate("crm.sequences.enrollments_title")}
      className="flex flex-col gap-2 text-sm max-md:[&_button]:min-h-[44px] max-md:[&_button]:min-w-[44px]"
    >
      <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {translate("crm.sequences.enrollments_title")}
      </h3>
      {items.length === 0 && (
        <p className="text-muted-foreground">
          {translate("crm.sequences.no_enrollment")}
        </p>
      )}
      <ul className="flex flex-col gap-1">
        {items.map((e) => (
          <li
            key={e.id}
            className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
          >
            <span className="min-w-0 break-words">
              <strong>{e.sequenceName}</strong>
              {e.nextStepAt !== null && (
                <>
                  {" · "}
                  {translate("crm.sequences.next_step", {
                    date: date(e.nextStepAt),
                  })}
                </>
              )}
            </span>
            <IconAction
              action="stop"
              tone="destructive"
              label={translate("crm.sequences.unenroll")}
              onClick={() => void unenroll(e.id)}
            />
          </li>
        ))}
      </ul>
      {sequences.length > 0 && (
        <div className="flex items-end gap-2">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs">
            {translate("crm.sequences.choose")}
            <select
              className={field}
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
            >
              <option value="" />
              {sequences.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <IconAction
            action="add"
            label={translate("crm.sequences.enroll")}
            disabled={!choice}
            onClick={() => void enroll()}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {translate(`crm.sequences.${error}`)}
        </p>
      )}
    </section>
  );
};
