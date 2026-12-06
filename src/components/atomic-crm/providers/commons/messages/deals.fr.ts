// Texts of the Affaires screens (board, record, edit, create).
export default {
  crm: {
    deals: {
      title: "Affaires",
      search: "Rechercher une affaire",
      filters: "Filtres",
      stages: {
        opportunity: "Opportunité",
        "proposal-sent": "Proposition envoyée",
        "in-negociation": "En négociation",
        won: "Gagnée",
        lost: "Perdue",
        delayed: "Reportée",
      },
      categories: {
        other: "Autre",
        copywriting: "Rédaction",
        "print-project": "Projet d'impression",
        "ui-design": "Conception d'interface",
        "website-design": "Conception de site web",
      },
      column_empty: "Aucune affaire",
      drag_instructions:
        "Pour déplacer cette affaire, appuyez sur la barre d'espace, puis sur les flèches, puis de nouveau sur la barre d'espace pour la déposer.",
      results: "%{smart_count} affaire |||| %{smart_count} affaires",
      announce: {
        start:
          "Affaire %{name} saisie à l'étape %{stage}, position %{position}. Utilisez les flèches pour la déplacer.",
        update: "Affaire %{name} : étape %{stage}, position %{position}.",
        update_none: "Affaire %{name} : aucune destination.",
        drop: "Affaire %{name} déplacée vers l'étape %{stage}, position %{position}.",
        cancel:
          "Déplacement annulé. L'affaire %{name} reste à l'étape %{stage}, position %{position}.",
      },
      move_to: "Déplacer « %{name} » vers l'étape",
      moved_toast: "Affaire « %{name} » déplacée vers l'étape %{stage}",
      stage_tabs: "Étapes des affaires",
      date_placeholder: "jj/mm/aaaa",
      reindex_error:
        "L'affaire est créée, mais l'ordre des affaires de l'étape n'a pas pu être mis à jour.",
      move_error: "Impossible de déplacer l'affaire.",
      add_to_stage: "Ajouter une affaire à l'étape %{stage}",
      empty_filtered: "Aucune affaire ne correspond à ces filtres.",
      none_selected: "Aucun choix",
      selected_summary:
        "%{smart_count} sélectionné : %{names} |||| %{smart_count} sélectionnés : %{names}",
      remove_choice: "Retirer %{name}",
      organization: "Organisation",
    },
  },
};
