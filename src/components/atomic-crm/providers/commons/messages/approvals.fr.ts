// Texts of the "À valider" screen.
export default {
  crm: {
    approvals: {
      subtitle:
        "Les actions sensibles demandées par une IA attendent ici votre accord avant d'être exécutées. Vous ne voyez que vos propres demandes ; les champs secrets sont masqués.",
      filter: "Filtrer par état",
      filters: {
        pending: "En attente",
        approved: "Validées",
        rejected: "Refusées",
        expired: "Expirées",
      },
      empty: {
        pending: "Rien à valider.",
        approved: "Aucune action validée.",
        rejected: "Aucune action refusée.",
        expired: "Aucune action expirée.",
      },
      empty_hint: "Les demandes des IA apparaissent ici.",
      status: {
        pending: "En attente",
        approved: "Validée",
        executed: "Exécutée",
        failed: "Échec",
        rejected: "Refusée",
        expired: "Expirée",
      },
      requested_by: "Demandé par %{requester}",
      requester_oauth: "une application IA (n° %{id})",
      requester_key: "une clé API (n° %{id})",
      result_code: "Code de réponse : %{code}",
      show_preview: "Voir le détail",
      hide_preview: "Masquer le détail",
      approve: "Valider",
      reject: "Refuser",
      executed_toast: "Action exécutée.",
      rejected_toast: "Action refusée.",
      failed_toast: "L'action a échoué (code %{code}).",
      error: "La requête a échoué. Réessayez.",
      risk: {
        high: "Risque élevé (%{smart_count}) : envoi, suppression, fusion, invitation, administration",
        medium: "Risque modéré (%{smart_count})",
      },
      pending_count:
        "%{smart_count} action en attente |||| %{smart_count} actions en attente",
    },
  },
};
