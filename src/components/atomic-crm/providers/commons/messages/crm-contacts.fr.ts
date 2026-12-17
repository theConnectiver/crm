// Texts of the CRM contact records (list, record, edit, create).
export default {
  crm: {
    contact_grid: {
      fields_button: "Champs",
      fields_label: "Champs affichés",
      close: "Fermer",
      columns_button: "Colonnes",
      columns_label: "Colonnes du tableau",
      move: "Déplacer la colonne %{column}",
      sort_by: "Trier par %{column}",
      resize: "Redimensionner la colonne %{column}",
      drag_instructions:
        "Pour déplacer cette colonne, appuyez sur la barre d’espace, puis sur les flèches, puis de nouveau sur la barre d’espace pour la déposer.",
      announce: {
        start:
          "Colonne %{column} saisie, position %{position}. Utilisez les flèches pour la déplacer.",
        update: "Colonne %{column} : position %{position}.",
        drop: "Colonne %{column} déposée en position %{position}.",
        cancel: "Déplacement de la colonne %{column} annulé.",
      },
      views_button: "Vues",
      views_label: "Vues enregistrées",
      views_empty: "Aucune vue enregistrée.",
      view_name: "Nom de la vue",
      view_save: "Enregistrer la vue",
      view_delete: "Supprimer la vue %{name}",
      views_error: "La vue n’a pas pu être enregistrée.",
      save_error: "La modification n’a pas été enregistrée.",
      edit_cell: "Modifier %{column} : %{value}",
      columns: {
        company: "Entreprise",
        first_name: "Prénom",
        last_name: "Nom de famille",
        title: "Fonction",
      },
    },
    contact_records: {
      list_label: "Liste des contacts",
      column_name: "Nom",
      select_column: "Sélection",
      select_mode: "Sélectionner",
      select_mode_done: "Terminer la sélection",
      select_all: "Tout sélectionner",
      bulk_merge: "Fusionner",
      select_row: "Sélectionner %{name}",
      search_label: "Rechercher un contact",
      search_hint: "Nom, e-mail ou téléphone",
      managed_by: "Responsable : %{owner}",
      statuses: {
        cold: "Froid",
        warm: "Tiède",
        hot: "Chaud",
        "in-contract": "En contrat",
      },
      account_manager: "Responsable",
      email_label: "Adresse e-mail",
      type_label: "Type",
      remove_email: "Supprimer l’adresse e-mail %{number}",
      remove_phone: "Supprimer le numéro de téléphone %{number}",
    },
  },
  resources: {
    contacts: {
      merge: {
        notes_moved:
          "%{smart_count} note rejoint le contact conservé |||| %{smart_count} notes rejoignent le contact conservé",
        tasks_moved:
          "%{smart_count} tâche rejoint le contact conservé |||| %{smart_count} tâches rejoignent le contact conservé",
        deals_moved:
          "%{smart_count} affaire change de contact |||| %{smart_count} affaires changent de contact",
        emails_moved:
          "%{smart_count} adresse e-mail s’ajoute au contact conservé |||| %{smart_count} adresses e-mail s’ajoutent au contact conservé",
        phones_moved:
          "%{smart_count} numéro de téléphone s’ajoute au contact conservé |||| %{smart_count} numéros de téléphone s’ajoutent au contact conservé",
      },
    },
  },
};
