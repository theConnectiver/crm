// Shared French strings for generic UI primitives. Screen parcels add their
// own `<screen>.fr.ts` file next to this one; index.ts picks it up.
export default {
  ra: {
    action: {
      clear_search: "Effacer la recherche",
      toggle_theme: "Changer de thème",
    },
    message: {
      authentication_error:
        "Le serveur d'authentification a renvoyé une erreur : nous n'avons pas pu vérifier vos autorisations.",
      select_all_limit_reached:
        "Il y a trop d'éléments pour tous les sélectionner. Nous avons sélectionné les %{max} premiers.",
      unsaved_changes:
        "Vos changements ne sont pas enregistrés. Quitter cette page ?",
    },
    validation: {
      oneOf: "Doit être au choix : %{options}",
      regex: "Doit respecter un format spécifique (regexp) : %{pattern}",
    },
    saved_queries: {
      remove_label_with_name: "Retirer « %{name} » de mes requêtes",
    },
    navigation: {
      breadcrumb_drawer_title: "Aller à",
      breadcrumb_drawer_instructions: "Choisissez une page.",
      no_results: "Aucun résultat.",
    },
    page: {
      // The stock "Créer %{name}" gives "Créer Affaire" (name is capitalised).
      create: "Création : %{name}",
    },
    theme: {
      light: "Clair",
      dark: "Sombre",
      system: "Système",
    },
  },
  crm: {
    common: {
      density_compact: "Lignes compactes",
      file: "Fichier",
      no_filtered_results: "Aucun résultat avec les filtres actuels.",
      rows_per_page: "Lignes par page",
      page_range: "%{offsetBegin}-%{offsetEnd} sur %{total}",
      previous: "Précédent",
      next: "Suivant",
    },
    edit_sheet: {
      contact_title: "Modifier le contact",
      deal_title: "Modifier l'affaire",
      edit_contact: "Modifier le contact %{name}",
      edit_deal: "Modifier l'affaire %{name}",
      unsaved_title: "Modifications non enregistrées",
      unsaved_message:
        "Vos changements ne sont pas enregistrés. Quitter cette feuille\u00A0?",
      cancel: "Annuler",
      discard: "Quitter sans enregistrer",
      save_error: "L'enregistrement a échoué. Réessayez.",
    },
  },
};
