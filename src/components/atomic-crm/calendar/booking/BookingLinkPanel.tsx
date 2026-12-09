import { useLocale, useTranslate } from "ra-core";
import { useCallback, useEffect, useState } from "react";

import { IconAction } from "../../misc/IconAction";

import {
  createBookingLinkApi,
  type BookingLinkApi,
  type BookingLinkStatus,
} from "./bookingApi";

const defaultApi = createBookingLinkApi();
const DURATIONS = [15, 30, 45, 60];

/** Create and revoke the public booking link of the user's calendar. */
export const BookingLinkPanel = ({
  api = defaultApi,
  origin = window.location.origin,
}: {
  api?: BookingLinkApi;
  /** Where the CRM is served: the link given to visitors starts with it. */
  origin?: string;
}) => {
  const translate = useTranslate();
  const locale = useLocale();
  const t = (key: string, _: string, args: object = {}) =>
    translate(`crm.booking_link.${key}`, { _, ...args });
  const formatDate = (iso: string | null) =>
    iso === null
      ? ""
      : new Date(iso).toLocaleDateString(locale, { dateStyle: "long" });

  const [accountId, setAccountId] = useState<string>();
  const [status, setStatus] = useState<BookingLinkStatus>();
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState(30);
  // The link, kept in memory only until the page is left or the link is revoked.
  const [link, setLink] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    async (id: string) => setStatus(await api.status(id)),
    [api],
  );

  useEffect(() => {
    let live = true;
    api
      .account()
      .then(async (who) => {
        if (!live) return;
        setAccountId(who.accountId);
        await load(who.accountId);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [api, load]);

  const act = async (work: (id: string) => Promise<void>) => {
    if (!accountId) return;
    setFailed(false);
    try {
      await work(accountId);
      await load(accountId);
    } catch {
      setFailed(true);
    }
  };

  const create = () =>
    act(async (id) => {
      const made = await api.create(id, {
        title: title.trim() || t("default_title", "Appointment"),
        durationMinutes: duration,
      });
      setLink(`${origin}${made.path}`);
      setCopied(false);
    });

  const revoke = () =>
    act(async (id) => {
      await api.revoke(id);
      setLink(undefined);
    });

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-base font-semibold">
          {t("title", "Booking link")}
        </h2>
        <p className="text-sm text-muted-foreground mt-1 max-w-[520px]">
          {t(
            "intro",
            "Let anyone book a free slot of your calendar with a public link. Visitors see only your free times, never your events. Revoke the link when you no longer need it.",
          )}
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          {t("name_label", "Name shown to visitors")}
          <input
            className="min-h-11 rounded-md border bg-background px-3 text-base"
            value={title}
            maxLength={100}
            placeholder={t("default_title", "Appointment")}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t("duration_label", "Duration")}
          <select
            className="min-h-11 rounded-md border bg-background px-3 text-base"
            value={duration}
            onChange={(event) => setDuration(Number(event.target.value))}
          >
            {DURATIONS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {t("minutes", "%{minutes} min", { minutes })}
              </option>
            ))}
          </select>
        </label>
        <IconAction
          action={status?.active ? "replaceBookingLink" : "createBookingLink"}
          variant="default"
          label={
            status?.active
              ? t("replace", "Create a new link")
              : t("create", "Create the booking link")
          }
          onClick={create}
          disabled={!accountId}
        />
        {status?.active && (
          <IconAction
            action="revokeBookingLink"
            tone="danger"
            label={t("revoke", "Revoke the booking link")}
            onClick={revoke}
          />
        )}
      </div>

      <div role="status" aria-live="polite">
        {link && (
          <div className="flex flex-col gap-2 border-t pt-5">
            <p className="font-semibold">
              {t("link_title", "Your booking link")}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code
                className="font-mono text-base break-all"
                data-testid="booking-link"
              >
                {link}
              </code>
              <IconAction
                action={copied ? "copied" : "copy"}
                label={copied ? t("copied", "Copied") : t("copy", "Copy")}
                onClick={copy}
              />
            </div>
            <p className="text-sm text-muted-foreground">
              {t(
                "link_notice",
                "Copy it now: it will not be shown again. A new link cancels this one.",
              )}
            </p>
          </div>
        )}
      </div>

      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t("error", "The request failed. Try again.")}
        </p>
      )}

      {status && (
        <p className="text-sm text-muted-foreground">
          {status.active
            ? t("active_since", "A link is active, created on %{date}.", {
                date: formatDate(status.createdAt),
              })
            : t("inactive", "No active link.")}
        </p>
      )}
    </div>
  );
};
