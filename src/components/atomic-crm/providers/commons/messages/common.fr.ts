// Shared French strings for generic UI primitives. Screen parcels add their
// own `<screen>.fr.ts` file next to this one; index.ts picks it up.
export default {
  ra: {
    action: {
      clear_search: "Effacer la recherche",
      toggle_theme: "Changer de thème",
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
      file: "Fichier",
      no_filtered_results: "Aucun résultat avec les filtres actuels.",
      rows_per_page: "Lignes par page",
      page_range: "%{offsetBegin}-%{offsetEnd} sur %{total}",
      previous: "Précédent",
      next: "Suivant",
    },
  },
};
