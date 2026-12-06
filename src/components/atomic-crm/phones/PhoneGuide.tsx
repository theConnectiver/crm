import { useTranslate } from "ra-core";
import { useState } from "react";

import { Segmented, SegmentedItem } from "@/components/ui/segmented";

import { CopyValue } from "./CopyValue";
import { PHONE_SETTINGS } from "./phoneSettings";

const { mail } = PHONE_SETTINGS;

const PLATFORMS = ["iphone", "android"] as const;
type Platform = (typeof PLATFORMS)[number];

const asPlatform = (value: unknown): Platform =>
  PLATFORMS.find((platform) => platform === value) ?? "iphone";

const Row = ({
  label,
  value,
  canCopy = true,
}: {
  label: string;
  value: string;
  canCopy?: boolean;
}) => (
  <div className="flex flex-wrap items-center gap-x-2 min-h-11 md:min-h-9">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="flex min-w-0 items-center gap-1">
      {canCopy ? (
        <CopyValue label={label} value={value} />
      ) : (
        <span>{value}</span>
      )}
    </dd>
  </div>
);

/** Settings for an iPhone and an Android phone, with the real hosts. */
export const PhoneGuide = ({ email }: { email?: string }) => {
  const translate = useTranslate();
  const t = (key: string, _: string) =>
    translate(`crm.phones.guide.${key}`, { _ });
  const p = (key: string, _: string) => translate(`crm.phones.${key}`, { _ });
  const [platform, setPlatform] = useState<Platform>("iphone");
  // DAV is served under the host that serves this very screen (ADR-014), so the
  // address shown is the one the browser is on, never a copy that could drift.
  const dav = { ...PHONE_SETTINGS.dav, host: window.location.host };
  const user = email ?? t("your_email", "your e-mail address");

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-base font-semibold">
          {t("title", "Set up a phone")}
        </h2>
        <p className="text-sm text-muted-foreground mt-1 max-w-[520px]">
          {t(
            "intro",
            "Use the e-mail address below as user name and an app password, never your usual password.",
          )}
        </p>
      </div>

      <section
        className="flex flex-col gap-2 border-t pt-5"
        aria-labelledby="guide-login"
      >
        <h3 id="guide-login" className="text-base font-semibold">
          {t("login_title", "Login for every account")}
        </h3>
        <dl className="text-sm flex flex-col gap-1">
          <Row
            label={t("user_name", "User name")}
            value={user}
            canCopy={email !== undefined}
          />
          <Row
            label={t("password", "Password")}
            value={t("app_password", "the app password of this device")}
            canCopy={false}
          />
        </dl>
      </section>

      <div className="flex flex-col gap-3 border-t pt-5">
        <Segmented
          value={platform}
          onValueChange={(value) => setPlatform(asPlatform(value))}
          aria-label={p("platform_label", "Platform")}
          className="w-full md:w-fit"
        >
          <SegmentedItem value="iphone">
            {p("platform_iphone", "iPhone")}
          </SegmentedItem>
          <SegmentedItem value="android">
            {p("platform_android", "Android")}
          </SegmentedItem>
        </Segmented>

        {platform === "iphone" ? (
          <section
            className="flex flex-col gap-2 rounded-lg border p-4"
            aria-labelledby="guide-apple"
          >
            <h3 id="guide-apple" className="text-base font-semibold">
              {t("apple_title", "iPhone and iPad")}
            </h3>
            <ol className="list-decimal pl-5 text-sm flex flex-col gap-1">
              <li>
                {t(
                  "apple_dav",
                  "Settings, Calendar (or Contacts), Accounts, Add Account, Other, then Add CalDAV Account (or CardDAV Account).",
                )}
              </li>
              <li>
                <span className="inline-flex flex-wrap items-center gap-x-2">
                  {t("server", "Server")}
                  <CopyValue label={t("server", "Server")} value={dav.host} />
                </span>
              </li>
              <li>
                {t(
                  "apple_mail",
                  "Settings, Mail, Accounts, Add Account, Other, then Add Mail Account, and choose IMAP.",
                )}
              </li>
            </ol>
          </section>
        ) : (
          <section
            className="flex flex-col gap-2 rounded-lg border p-4"
            aria-labelledby="guide-android"
          >
            <h3 id="guide-android" className="text-base font-semibold">
              {t("android_title", "Android")}
            </h3>
            <ol className="list-decimal pl-5 text-sm flex flex-col gap-1">
              <li>
                {t(
                  "android_dav",
                  "Android has no built-in CalDAV or CardDAV: install a sync app such as DAVx5, add an account with a URL and user name.",
                )}
              </li>
              <li>
                <span className="inline-flex flex-wrap items-center gap-x-2">
                  {t("base_url", "Base URL")}
                  <CopyValue
                    label={t("base_url", "Base URL")}
                    value={`https://${dav.host}`}
                  />
                </span>
              </li>
              <li>
                {t(
                  "android_mail",
                  "In your mail app, add an account of type IMAP (Other).",
                )}
              </li>
            </ol>
          </section>
        )}
      </div>

      <section
        className="flex flex-col gap-2 border-t pt-5"
        aria-labelledby="guide-hosts"
      >
        <h3 id="guide-hosts" className="text-base font-semibold">
          {t("hosts_title", "Hosts and paths")}
        </h3>
        <dl className="text-sm flex flex-col gap-1">
          <Row
            label={t("calendar", "Calendar (CalDAV)")}
            value={`${dav.host}${dav.calendarPath}`}
          />
          <Row
            label={t("contacts", "Contacts (CardDAV)")}
            value={`${dav.host}${dav.contactsPath}`}
          />
          <Row
            label={t("discovery_calendar", "Automatic discovery (CalDAV)")}
            value={dav.wellKnownCalendar}
          />
          <Row
            label={t("discovery_contacts", "Automatic discovery (CardDAV)")}
            value={dav.wellKnownContacts}
          />
          <Row
            label={t("imap", "Incoming mail (IMAP, SSL/TLS)")}
            value={`${mail.host}:${mail.imapPort}`}
          />
          <Row
            label={t("smtp", "Outgoing mail (SMTP, SSL/TLS)")}
            value={`${mail.host}:${mail.smtpPort}`}
          />
        </dl>
      </section>
    </div>
  );
};
