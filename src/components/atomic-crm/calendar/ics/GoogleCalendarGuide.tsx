import { useTranslate } from "ra-core";

/** How to subscribe to the feed from Google Agenda. */
export const GoogleCalendarGuide = () => {
  const translate = useTranslate();
  const t = (key: string, _: string) =>
    translate(`crm.ics_feed.guide.${key}`, { _ });

  return (
    <section
      className="flex flex-col gap-2 border-t pt-5"
      aria-labelledby="ics-guide"
    >
      <h2 id="ics-guide" className="text-base font-semibold">
        {t("title", "Subscribe from Google Calendar")}
      </h2>
      <ol className="list-decimal pl-5 text-sm flex flex-col gap-1">
        <li>{t("step_open", "Open Google Calendar on a computer.")}</li>
        <li>
          {t(
            "step_add",
            "Next to Other calendars, click the + button, then From URL.",
          )}
        </li>
        <li>
          {t("step_paste", "Paste the subscription link you copied here.")}
        </li>
        <li>{t("step_confirm", "Click Add calendar.")}</li>
      </ol>
      <p className="text-sm text-muted-foreground">
        {t(
          "note_read_only",
          "The calendar is read-only in Google: change your appointments in the CRM.",
        )}
      </p>
      <p className="text-sm text-muted-foreground">
        {t(
          "note_delay",
          "Google refreshes a subscribed calendar every few hours, sometimes up to a day. New appointments do not appear at once.",
        )}
      </p>
      <p className="text-sm text-muted-foreground">
        {t(
          "note_phone",
          "The Google Calendar app on a phone does not add a calendar from a URL: do it on a computer, it then shows on the phone.",
        )}
      </p>
    </section>
  );
};
