// Texts of the assistant panel.
export default {
  crm: {
    assistant: {
      title: "Assistant",
      subtitle:
        "Posez une question : l'assistant agit avec vos droits, et toute action sensible attend votre accord dans « À valider ».",
      question: "Votre demande",
      ask: "Envoyer la demande",
      empty: "Aucune demande pour l'instant.",
      steps: "Étapes",
      status: {
        queued: "En attente",
        running: "En cours",
        done: "Terminée",
        failed: "Échec",
      },
      step_tool: "Outil utilisé : %{name}",
      step_error: "Outil en erreur : %{name}",
      step_refused: "Outil refusé : %{name}",
      tool: {
        search_everything: "recherche dans le CRM",
        contact_overview: "fiche d'un contact",
        daily_brief: "point du jour",
        schedule_follow_up: "planification d'une relance",
        list: "consultation d'une liste",
        get: "consultation d'une fiche",
        create: "création",
        update: "modification",
        delete: "suppression",
        other: "outil du CRM",
      },
      held: "Action n° %{id} en attente de votre accord",
      open_approval: "Ouvrir l'action n° %{id} dans À valider",
      disabled_title: "L'assistant est désactivé",
      disabled_hint:
        "Un administrateur doit l'activer dans les Réglages avant que vous puissiez lui poser une question.",
      error: {
        disabled:
          "L'assistant est désactivé. Un administrateur peut l'activer.",
        too_many:
          "Trop de demandes sont en attente. Patientez, puis réessayez.",
        restart:
          "La demande a été interrompue par un redémarrage du serveur. Posez-la de nouveau.",
        unreachable:
          "Le modèle est injoignable. Vérifiez sa connexion, puis réessayez.",
        timeout:
          "Le modèle n'a pas répondu à temps. Réessayez dans un instant.",
        max_steps:
          "La demande est trop longue à traiter. Reformulez-la plus simplement.",
        consent:
          "Votre accord n'a pas pu être obtenu pour cette demande. Reconnectez-vous, puis réessayez.",
        no_endpoint:
          "Aucune adresse de modèle n'est définie. Un administrateur doit la renseigner.",
        http: "Le modèle a refusé la demande. Réessayez plus tard.",
        generic: "La demande a échoué. Réessayez dans un instant.",
      },
    },
  },
};
