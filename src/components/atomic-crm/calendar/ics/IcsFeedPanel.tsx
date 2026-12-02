import { useLocale, useTranslate } from "ra-core";
import { useCallback, useEffect, useState } from "react";

import { IconAction } from "../../misc/IconAction";

import { GoogleCalendarGuide } from "./GoogleCalendarGuide";
import {
  createIcsFeedApi,
  type FeedAccount,
  type FeedStatus,
  type IcsFeedApi,
} from "./icsFeedApi";

const defaultApi = createIcsFeedApi();

/** Create and revoke the read-only subscription link of the user's calendar. */
export const IcsFeedPanel = ({
  api = defaultApi,
  origin = window.location.origin,
}: {
  api?: IcsFeedApi;
  /** Where the CRM is served: the link given to Google starts with it. */
  origin?: string;
}) => {
  const translate = useTranslate();
  const locale = useLocale();
  const formatDate = (iso: string | null) =>
    iso === null
      ? ""
      : new Date(iso).toLocaleDateString(locale, { dateStyle: "long" });
  const t = (key: string, _: string, args: object = {}) =>
    translate(`crm.ics_feed.${key}`, { _, ...args });

  const [account, setAccount] = useState<FeedAccount>();
  const [status, setStatus] = useState<FeedStatus>();
  // The link, kept in memory only until the page is left or the token is revoked.
  const [link, setLink] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    async (who: FeedAccount) => setStatus(await api.status(who.accountId)),
    [api],
  );

  useEffect(() => {
    let live = true;
    api
      .account()
      .then(async (who) => {
        if (!live) return;
        setAccount(who);
        await load(who);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [api, load]);

  const act = async (work: (who: FeedAccount) => Promise<void>) => {
    if (!account) return;
    setFailed(false);
    try {
      await work(account);
      await load(account);
    } catch {
      setFailed(true);
    }
  };

  const create = () =>
    act(async (who) => {
      const made = await api.create(who.accountId);
      setLink(`${origin}${made.path}`);
      setCopied(false);
      setCopyFailed(false);
    });

  const revoke = () =>
    act(async (who) => {
      await api.revoke(who.accountId);
      setLink(undefined);
    });

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-base font-semibold">
          {t("title", "Calendar subscription")}
        </h2>
        <p className="text-sm text-muted-foreground mt-1 max-w-[520px]">
          {t(
            "intro",
            "Show your appointments in Google Calendar with a read-only link. Anyone who has the link can read your appointments: keep it private, and revoke it if it leaks.",
          )}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <IconAction
          action={status?.active ? "replaceFeedLink" : "createFeedLink"}
          variant="default"
          label={
            status?.active
              ? t("replace", "Create a new link")
              : t("create", "Create the subscription link")
          }
          onClick={create}
          disabled={!account}
        />
        {status?.active && (
          <IconAction
            action="revokeFeedLink"
            tone="danger"
            label={t("revoke", "Revoke the link")}
            onClick={revoke}
          />
        )}
      </div>

      <div role="status" aria-live="polite">
        {link && (
          <div className="flex flex-col gap-2 border-t pt-5">
            <p className="font-semibold">
              {t("link_title", "Your subscription link")}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code
                className="font-mono text-base break-all"
                data-testid="ics-link"
              >
                {link}
              </code>
              <IconAction
                action={copied ? "copied" : "copy"}
                label={copied ? t("copied", "Copied") : t("copy", "Copy")}
                onClick={copy}
              />
            </div>
            {copyFailed && (
              <p role="alert" className="text-sm text-destructive">
                {t(
                  "copy_failed",
                  "Copy failed. Select the link and copy it by hand.",
                )}
              </p>
            )}
            <p role="note" className="text-sm font-medium">
              {t(
                "link_warning",
                "Anyone who has this link can see your whole calendar, including private appointments. Do not share it.",
              )}
            </p>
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
          {status.active && status.lastUsedAt !== null && (
            <>
              {" "}
              {t("last_read", "Last read on %{date}.", {
                date: formatDate(status.lastUsedAt),
              })}
            </>
          )}
        </p>
      )}

      <GoogleCalendarGuide />
    </div>
  );
};
