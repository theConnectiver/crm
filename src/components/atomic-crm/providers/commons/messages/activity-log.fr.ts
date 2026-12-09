// Texts of the "Activité" screen (audit log).
export default {
  crm: {
    activity: {
      subtitle:
        "Chaque modification de vos données, avec son auteur. Vous pouvez annuler une modification tant que la fiche n'a pas changé depuis.",
      filter: "Filtrer par auteur",
      filters: {
        all: "Tous",
        user: "Utilisateurs",
        client: "Applications",
        assistant: "Assistant",
      },
      actor: {
        user: "Utilisateur",
        client: "Application",
        assistant: "Assistant",
        system: "Système",
      },
      actor_named: {
        user: "Par %{name}",
        client: "Par l'application %{name}",
        assistant: "Par l'assistant %{name}",
        system: "Système",
      },
      action: {
        create: "%{entity} n° %{id} créé(e)",
        update: "%{entity} n° %{id} modifié(e)",
        delete: "%{entity} n° %{id} supprimé(e)",
      },
      entities: {
        companies: "Entreprise",
        contacts: "Contact",
        contact_notes: "Note de contact",
        deals: "Affaire",
        deal_notes: "Note d'affaire",
        tags: "Étiquette",
        tasks: "Tâche",
      },
      is_undo: "Annulation",
      undo: "Annuler cette modification",
      undone: "Modification annulée.",
      undo_failed:
        "Impossible d'annuler : la fiche a changé depuis cette modification.",
      empty: "Aucune modification pour ce filtre.",
      more: "Afficher plus",
      error: "La requête a échoué. Réessayez.",
    },
  },
};
