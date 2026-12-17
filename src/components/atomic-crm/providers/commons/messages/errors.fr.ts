// Sentences for failed calls: one per cause, always with the gesture to make.
// `providers/commons/errors.ts` picks the key; no raw server text is shown.
export default {
  crm: {
    errors: {
      generic: "La demande a échoué. Vérifiez les valeurs saisies.",
      invalid_request: "La demande a échoué. Vérifiez les valeurs saisies.",
      offline: "Connexion impossible. Vérifiez votre réseau, puis réessayez.",
      session_expired: "Votre session a expiré. Reconnectez-vous.",
      forbidden: "Vous n'avez pas accès à cette action.",
      not_found: "Introuvable. Quelqu'un l'a peut-être supprimé.",
      conflict:
        "Un autre changement a eu lieu entre-temps. Actualisez, puis réessayez.",
      delete_blocked_foreign_children:
        "Suppression impossible : des éléments liés appartiennent à d'autres utilisateurs.",
      too_large: "Le fichier est trop volumineux.",
      too_many_requests:
        "Trop de demandes. Patientez un instant, puis réessayez.",
      unavailable: "Le serveur ne répond pas. Réessayez dans un instant.",
      server: "Le serveur a rencontré un problème. Réessayez dans un instant.",
      upstream:
        "Le serveur de messagerie ne répond pas correctement. Réessayez dans un instant.",
      not_implemented:
        "Cette fonction n'est pas encore disponible sur ce serveur.",
      timeout: "Le serveur met trop de temps à répondre. Réessayez.",
      load_title: "Impossible de charger les données",
      retry: "Réessayer",
      render_title: "Cet écran a rencontré un problème",
      render_message:
        "Une erreur est survenue à l'affichage de cet écran. Le reste de l'application fonctionne : réessayez, ou ouvrez un autre écran.",
      chunk_title: "Cet écran n'a pas pu se charger",
      chunk_message:
        "Une partie de l'application n'a pas pu être téléchargée, sans doute après une mise à jour ou une coupure réseau. Rechargez la page pour réessayer.",
      details: "Détails techniques",
      loading: "Chargement en cours",
      validation: {
        domain: "Saisissez un nom de domaine valide, par exemple exemple.fr.",
        email: "Saisissez une adresse e-mail valide.",
        local_part: "Saisissez la partie de l'adresse avant le @.",
        address_or_domain:
          "Saisissez une adresse e-mail, ou un domaine écrit @exemple.fr.",
        ip_network: "Saisissez une adresse IP ou un réseau CIDR.",
        dkim_selector:
          "Le sélecteur n'accepte que des minuscules, des chiffres et des tirets.",
        snake_case:
          "Utilisez des minuscules, des chiffres et des tirets bas, en commençant par une lettre.",
        unique: "Cette valeur existe déjà.",
        end_after_start: "La fin doit venir après le début.",
      },
    },
  },
};
