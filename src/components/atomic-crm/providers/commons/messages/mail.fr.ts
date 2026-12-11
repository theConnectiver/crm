// Texts of the Messagerie screen. Merged over the shared catalogue, so a key
// repeated here replaces the older wording.
export default {
  crm: {
    mail: {
      page_title: "Messagerie",
      panes: {
        unavailable: "Boîte indisponible",
        retry: "Réessayer",
        no_folders: "Aucun dossier",
        refresh: "Actualiser la boîte",
        unified: "Toutes les boîtes de réception",
        collapse: "Replier la boîte %{email}",
        expand: "Déplier la boîte %{email}",
        account_tag: "Boîte : %{email}",
        row_archive: "Archiver le message",
        row_trash: "Supprimer le message",
        row_read: "Marquer le message comme lu",
        row_unread: "Marquer le message comme non lu",
        navigation: "Boîtes et dossiers",
        boxes: "Boîtes",
        folders: "Dossiers",
        reading: "Lecture",
        reading_empty: "Choisissez une conversation pour la lire.",
        reading_empty_hint: "Elle s’affiche ici, avec ses réponses.",
        rail: "Raccourcis des dossiers",
        resize_folders: "Redimensionner le volet des dossiers",
        resize_list: "Redimensionner la liste des messages",
        resize_hint:
          "Glissez pour redimensionner, double-cliquez pour rétablir",
        toggle: "Boîtes et dossiers : %{name}",
      },
      roles: {
        inbox: "Réception",
        drafts: "Brouillons",
        sent: "Envoyés",
        archive: "Archives",
        junk: "Pourriel",
        trash: "Corbeille",
      },
      folder_menu: {
        actions: "Actions du dossier « %{name} »",
        name_label: "Nom du dossier",
        cancel: "Annuler",
        new_title: "Nouveau dossier",
      },
      list: {
        summary: "%{messages}, %{unread}",
        messages_count: "%{smart_count} message |||| %{smart_count} messages",
        unread_count: "%{smart_count} non lu |||| %{smart_count} non lus",
        error:
          "La messagerie est indisponible pour le moment. Réessayez dans un instant.",
        flagged: "Marqué d’une étoile",
        unread_only: "Non lus seulement",
        follow: "Ajouter une étoile à ce message",
        search_scope: "Rechercher dans la messagerie",
        select_all: "Tout sélectionner",
        attachment: "Pièce jointe",
        filtered_empty: "Aucun message ne correspond aux filtres.",
      },
      filters: {
        advanced: "Recherche avancée",
        from: "De",
        from_hint: "Nom ou adresse",
        subject: "Objet",
        subject_hint: "Mots de l’objet",
        attachment: "Avec pièce jointe",
        starred: "Suivis (étoile)",
        after: "Reçus à partir du",
        before: "Reçus jusqu’au",
        after_hint: "Premier jour inclus",
        before_hint: "Dernier jour inclus",
        reset: "Réinitialiser",
        scope: "Ces filtres s’appliquent à tous les messages du dossier.",
      },
      folders: {
        counters:
          "%{smart_count} non lu sur %{total} |||| %{smart_count} non lus sur %{total}",
      },
      actions: {
        flag: "Ajouter une étoile",
        unflag: "Retirer l’étoile",
        mark_read: "Marquer lu",
        mark_unread: "Marquer non lu",
        junk: "Pourriel",
        clear_selection: "Tout désélectionner",
      },
      undo: {
        failed:
          "Impossible d’annuler : le message n’a pas pu être remis dans son dossier",
        archived:
          "%{smart_count} message archivé |||| %{smart_count} messages archivés",
        trashed:
          "%{smart_count} message supprimé |||| %{smart_count} messages supprimés",
        moved:
          "%{smart_count} message déplacé |||| %{smart_count} messages déplacés",
        destroyed:
          "%{smart_count} message supprimé définitivement |||| %{smart_count} messages supprimés définitivement",
      },
      reader: {
        compose_window: "Rédaction d’un message",
        toggle_full: "Plein écran ou panneau",
      },
    },
  },
};
