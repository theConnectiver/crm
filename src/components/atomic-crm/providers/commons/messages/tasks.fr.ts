// Texts of the Tasks screen.
export default {
  resources: {
    tasks: {
      types: {
        none: "Aucun",
        email: "E-mail",
        demo: "Démonstration",
        lunch: "Déjeuner",
        meeting: "Réunion",
        "follow-up": "Relance",
        "thank-you": "Remerciement",
        ship: "Envoi",
        call: "Appel",
      },
      actions: {
        mark_done: "Marquer « %{text} » comme terminée",
        mark_undone: "Marquer « %{text} » comme à faire",
      },
      scope: {
        label: "Tâches à afficher",
        mine: "Mes tâches",
        all: "Toutes les tâches",
      },
      due: {
        today: "Aujourd’hui",
        tomorrow: "Demain",
        in_days: "Dans %{days} j",
        overdue: "En retard de %{days} j",
      },
      done_toast: "Tâche terminée",
      update_failed:
        "La tâche n’a pas pu être mise à jour. Modification annulée.",
      undo_failed: "Impossible d’annuler : la tâche n’a pas pu être rouverte",
    },
  },
};
