// Texts of the Agenda screen (the older keys stay in frenchCrmMessages.ts).
export default {
  crm: {
    calendar: {
      sidebar: "Agendas et invitations",
      my_calendars: "Mes agendas",
      default_calendar: "Agenda personnel",
      new_event: "Nouvel événement",
      open_day: "Ouvrir %{day}",
      open_day_events:
        "Ouvrir %{day}, %{smart_count} événement |||| Ouvrir %{day}, %{smart_count} événements",
      pending_invitations: "Invitations en attente",
      no_invitations: "Aucune invitation en attente.",
      invitation_from: "De %{from}",
      accept: "Accepter",
      maybe: "Peut-être",
      decline: "Refuser",
      answer_failed: "Votre réponse n'a pas pu être enregistrée.",
      sync_note: "Les agendas se synchronisent avec le téléphone par CalDAV.",
      sync_link: "Voir les réglages",
      editor: {
        title: "Titre",
        start: "Début",
        end: "Fin",
        location: "Lieu",
        invitees: "Invités",
        invitees_help:
          "Tapez un nom ou une adresse. Les invités du serveur reçoivent l'invitation de l'agenda ; pour une adresse extérieure, rien n'est envoyé par le CRM.",
        deal: "Affaire",
        deal_none: "Aucune affaire",
        answers: "Réponses",
        cancelled: "Cet événement est annulé.",
        save: "Enregistrer",
        create: "Créer l'événement",
        cancel_event: "Annuler l'événement",
        save_failed: "L'enregistrement a échoué.",
        errors: {
          title_required: "Indiquez un titre.",
          dates_required: "Indiquez le début et la fin.",
          end_after_start: "La fin doit être après le début.",
          invalid_address: "Adresse invalide : %{address}",
        },
      },
      deal_events: {
        title: "Événements",
        empty: "Aucun événement pour cette affaire.",
        cancelled: "annulé",
      },
    },
  },
};
