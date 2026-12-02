import { useTranslate } from "ra-core";

import { PHONE_SETTINGS } from "./phoneSettings";

const { mail } = PHONE_SETTINGS;

const Value = ({ children }: { children: string | number }) => (
  <code className="font-mono text-sm">{children}</code>
);

const Row = ({ label, value }: { label: string; value: string | number }) => (
  <div className="flex flex-wrap gap-x-2">
    <dt className="text-muted-foreground">{label}</dt>
    <dd>
      <Value>{value}</Value>
    </dd>
  </div>
);

/** Settings for an iPhone and an Android phone, with the real hosts. */
export const PhoneGuide = ({ email }: { email?: string }) => {
  const translate = useTranslate();
  const t = (key: string, _: string) =>
    translate(`crm.phones.guide.${key}`, { _ });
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
          <Row label={t("user_name", "User name")} value={user} />
          <Row
            label={t("password", "Password")}
            value={t("app_password", "the app password of this device")}
          />
        </dl>
      </section>

      <section
        className="flex flex-col gap-2 border-t pt-5"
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
            {t("server", "Server")} <Value>{dav.host}</Value>
          </li>
          <li>
            {t(
              "apple_mail",
              "Settings, Mail, Accounts, Add Account, Other, then Add Mail Account, and choose IMAP.",
            )}
          </li>
        </ol>
      </section>

      <section
        className="flex flex-col gap-2 border-t pt-5"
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
            {t("base_url", "Base URL")} <Value>{`https://${dav.host}`}</Value>
          </li>
          <li>
            {t(
              "android_mail",
              "In your mail app, add an account of type IMAP (Other).",
            )}
          </li>
        </ol>
      </section>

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
            label={t("discovery", "Automatic discovery")}
            value={`${dav.wellKnownCalendar} ${dav.wellKnownContacts}`}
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
