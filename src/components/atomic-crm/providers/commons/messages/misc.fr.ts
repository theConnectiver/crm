// Texts of the miscellaneous screens (not-found page, JSON import page).
export default {
  crm: {
    undo: {
      action: "Annuler",
      failed: "La suppression a échoué",
    },
    not_found: {
      title: "Page introuvable",
      message:
        "L'adresse saisie est incorrecte, ou ce lien ne fonctionne plus.",
      links: {
        contacts: "Contacts",
        deals: "Affaires",
        home: "Accueil",
      },
    },
    access_denied: {
      title: "Accès réservé à l'administrateur",
      back: "Retour à l'accueil",
    },
    import: {
      title: "Importer depuis un fichier JSON",
      idle: {
        description_1:
          "Vous pouvez importer des commerciaux, des entreprises, des contacts, des notes et des tâches.",
      },
      entities: {
        sales: "Commerciaux",
        companies: "Entreprises",
        contacts: "Contacts",
        notes: "Notes",
        tasks: "Tâches",
      },
      sample_link: "fichier d'exemple",
    },
  },
};
