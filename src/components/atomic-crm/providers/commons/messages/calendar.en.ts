// Texts of the Agenda screen (the older keys stay in englishCrmMessages.ts).
export default {
  crm: {
    calendar: {
      sidebar: "Calendars and invitations",
      my_calendars: "My calendars",
      default_calendar: "Personal calendar",
      new_event: "New event",
      open_day: "Open %{day}",
      open_day_events:
        "Open %{day}, %{smart_count} event |||| Open %{day}, %{smart_count} events",
      pending_invitations: "Pending invitations",
      no_invitations: "No pending invitation.",
      invitation_from: "From %{from}",
      accept: "Accept",
      maybe: "Maybe",
      decline: "Decline",
      answer_failed: "Your answer could not be saved.",
      sync_note: "Calendars sync with the phone over CalDAV.",
      sync_link: "See the settings",
      editor: {
        title: "Title",
        start: "Start",
        end: "End",
        location: "Location",
        invitees: "Invitees",
        invitees_help:
          "Type a name or an address. Invitees on the server get the calendar invitation; for an outside address, the CRM sends nothing.",
        deal: "Deal",
        deal_none: "No deal",
        answers: "Answers",
        cancelled: "This event is cancelled.",
        save: "Save",
        create: "Create the event",
        cancel_event: "Cancel the event",
        save_failed: "Saving failed.",
        errors: {
          title_required: "Enter a title.",
          dates_required: "Enter the start and the end.",
          end_after_start: "The end must be after the start.",
          invalid_address: "Invalid address: %{address}",
        },
      },
      deal_events: {
        title: "Events",
        empty: "No event for this deal.",
        cancelled: "cancelled",
      },
    },
  },
};
