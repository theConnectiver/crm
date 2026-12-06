// Texts of the cards for appointments found by the intake in the contact hub
// timeline. « Annuler » (insertion_undo) and « Rendez-vous retiré de l’agenda »
// (insertion_removed) come from hub-appointments.fr.ts.
export default {
  crm: {
    hub: {
      cards: {
        detected_label_inserted:
          "Rendez-vous ajouté automatiquement : %{title}, %{when}",
        detected_label_suggested: "Rendez-vous détecté : %{title}, %{when}",
        detected_inserted_title: "Ajouté automatiquement",
        detected_suggested_title: "Rendez-vous détecté",
        detected_default_title: "Rendez-vous",
        detected_add: "Ajouter à l’agenda",
        detected_dismiss: "Ignorer",
        detected_dismissed: "Suggestion ignorée",
        detected_added: "Rendez-vous ajouté à votre agenda.",
        detected_kept:
          "Ce rendez-vous a été modifié depuis son ajout : il reste dans votre agenda.",
        detected_error: "L’opération a échoué. Réessayez.",
      },
    },
  },
};
