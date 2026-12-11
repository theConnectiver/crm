// Texts of the "Séquences" screen and of the enrollment panel (CRM-6).
export default {
  crm: {
    sequences: {
      subtitle:
        "Une séquence enchaîne des relances : à chaque étape, une tâche est créée pour vous au jour prévu. Rien n'est jamais envoyé automatiquement : une étape mail ne contient qu'un brouillon à valider.",
      empty: "Aucune séquence.",
      empty_hint: "Créez une séquence pour planifier vos relances.",
      new: "Nouvelle séquence",
      edit: "Modifier la séquence",
      delete: "Supprimer la séquence",
      delete_confirm_title: "Supprimer la séquence",
      delete_confirm:
        "Supprimer la séquence « %{name} » ? Les contacts inscrits ne seront plus relancés.",
      delete_confirm_action: "Confirmer la suppression",
      cancel: "Annuler",
      save: "Enregistrer la séquence",
      save_error:
        "La séquence n'a pas pu être enregistrée. Donnez-lui un nom et au moins une étape avec un texte.",
      add_step: "Ajouter une étape",
      remove_step: "Retirer l'étape",
      step_count: "%{smart_count} étape |||| %{smart_count} étapes",
      step_summary: "J+%{days} · %{kind} : %{text}",
      kinds: { task: "Tâche", mail_draft: "Brouillon de mail" },
      fields: {
        name: "Nom de la séquence",
        day_offset: "Jour (J+)",
        kind: "Type d'étape",
        text: "Texte de la tâche",
        draft: "Brouillon du mail",
      },
      enrollments_title: "Séquences de relance",
      no_enrollment: "Aucune séquence en cours.",
      next_step: "prochaine étape le %{date}",
      choose: "Séquence",
      enroll: "Inscrire à la séquence",
      unenroll: "Arrêter la séquence",
      load_error: "Les séquences n'ont pas pu être chargées.",
      enroll_error:
        "L'inscription a échoué : le contact est peut-être déjà inscrit à cette séquence.",
    },
  },
};
