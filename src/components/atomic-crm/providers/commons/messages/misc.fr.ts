// Texts of the miscellaneous screens (not-found page, import page).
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
      title: "Importer des données",
      subtitle:
        "Déposez un fichier CSV ou JSON : un aperçu s'affiche avant l'import.",
      subtitle_csv:
        "Déposez un fichier CSV : un aperçu s'affiche avant l'import.",
      idle: {
        description_csv:
          "Un fichier CSV importe des contacts, des entreprises ou des affaires.",
        description_1:
          "Un fichier CSV importe des contacts, des entreprises ou des affaires ; un fichier JSON importe l'équipe, les entreprises, les contacts, les notes et les tâches.",
        description_2: "Modèle de fichier JSON :",
      },
      file_label: "Fichier à importer",
      drop: "Déposez votre fichier ici, ou touchez pour le choisir",
      resource: "Données du fichier CSV",
      preview: {
        title: "Aperçu",
        summary_csv: "%{total} lignes détectées (%{entity}).",
        summary_json: "Fichier JSON : %{details}.",
        shown: "Aperçu des %{shown} premières lignes.",
      },
      toast: {
        complete:
          "Import terminé : %{imported} enregistrements importés, %{failed} en erreur.",
      },
      error: {
        invalid_file:
          "Ce fichier est vide ou illisible. Vérifiez qu'il s'agit d'un fichier CSV ou JSON valide.",
        too_large:
          "Ce fichier dépasse 10 Mo. Découpez-le en plusieurs fichiers plus petits.",
      },
      entities: {
        sales: "Équipe",
        companies: "Entreprises",
        contacts: "Contacts",
        deals: "Affaires",
        notes: "Notes",
        tasks: "Tâches",
      },
      sample_link: "fichier d'exemple",
      mapping: {
        title: "Correspondance des colonnes",
        help: "Choisissez la colonne de votre fichier qui alimente chaque champ du contact.",
        none: "Ne pas importer",
        fields: {
          first_name: "Prénom",
          last_name: "Nom",
          company: "Entreprise",
          title: "Fonction",
          email_work: "E-mail professionnel",
          email_home: "E-mail personnel",
          email_other: "E-mail autre",
          phone_work: "Téléphone professionnel",
          phone_home: "Téléphone personnel",
          phone_other: "Téléphone autre",
          gender: "Genre",
          background: "Notes",
          first_seen: "Première vue",
          last_seen: "Dernière vue",
          has_newsletter: "Lettre d'information",
          status: "Statut",
          tags: "Étiquettes",
          linkedin_url: "Profil LinkedIn",
        },
      },
      duplicates: {
        title: "Doublons possibles",
        help: "%{count} ligne(s) ressemblent à un contact existant. Rien n'est fusionné : choisissez pour chacune.",
        reason_email: "Même adresse e-mail que %{where}.",
        reason_name_company: "Même nom et même entreprise que %{where}.",
        against_existing: "l'un de vos contacts",
        against_file: "l'une des lignes précédentes du fichier",
        skip: "Ignorer cette ligne",
        create: "Créer quand même",
        choice: "Choix pour %{name}",
        truncated:
          "Seuls %{loaded} de vos %{total} contacts existants ont été vérifiés : les doublons parmi les autres ne peuvent pas être détectés.",
      },
      sample_csv_link: "Télécharger un modèle CSV",
    },
  },
};
