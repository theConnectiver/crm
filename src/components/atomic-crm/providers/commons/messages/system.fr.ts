// Texts of the Antispam and system screen.
export default {
  crm: {
    system: {
      title: "Antispam et système",
      subtitle:
        "Rapports et antispam, puis journaux et certificats du serveur de messagerie.",
      sections: "Sections",
      tabs: {
        reports: "Rapports",
        antispam: "Antispam",
        logs: "Journaux",
        certificates: "Certificats",
      },
      loading: "Chargement…",
      saved: "Enregistré.",
      stepper: {
        decrease: "Diminuer : %{label}",
        increase: "Augmenter : %{label}",
      },
      units: { minutes: "%{count} min" },
      failure: {
        unavailable:
          "Le serveur de messagerie ne répond pas. Réessayez dans un instant.",
        generic: "La demande a échoué. Réessayez.",
      },
      reports: {
        ok: "Conforme",
        failures: "%{count} en échec",
        source: "Adresse source",
        messages: "Messages",
        decision: "Décision",
        policy: "Politique",
        mx: "Serveurs",
        successful: "Sessions réussies",
        failed: "Sessions en échec",
        period: "Période : %{period}.",
        empty: "Aucun rapport.",
        kind: "Type de rapport",
        direction: "Sens",
        received: "Reçus",
        outgoing: "À envoyer",
      },
      thresholds: {
        title: "Seuils",
        enabled: "Filtre antispam activé",
        spam: "Classer en pourriel à partir d’un score de",
        reject: "Refuser à la réception à partir d’un score de",
        discard: "Écarter sans réponse à partir d’un score de",
        greylist: "Temporiser les expéditeurs inconnus (greylisting)",
        greylist_minutes: "Délai de temporisation, en minutes",
        trust_contacts:
          "Faire confiance aux expéditeurs présents dans vos contacts",
        trust_replies: "Faire confiance aux réponses à vos messages",
      },
      lists: {
        title: "Toujours autoriser et toujours bloquer",
        allow: "Toujours autoriser",
        block: "Toujours bloquer",
        allow_input: "Adresse, domaine ou IP à autoriser",
        block_input: "Adresse, domaine ou IP à bloquer",
        placeholder: "adresse, domaine ou IP",
        add: "Ajouter",
        empty: "Aucune entrée.",
        kind_ip: "Adresse IP, tout le serveur",
        kind_sender: "Expéditeur, compte choisi",
        remove: "Retirer %{address}",
        removed: "%{address} retiré.",
        account: "Compte pour les expéditeurs",
        scope:
          "Les adresses d’expéditeur valent pour le compte choisi. Les adresses IP valent pour tout le serveur.",
      },
      learning: {
        title: "Apprentissage",
        intro: "Choisissez les sources dont l’apprentissage tire ses exemples.",
        ham_card: "Apprendre les bons messages des expéditeurs de vos contacts",
        ham_reply: "Apprendre les bons messages issus de réponses",
        spam_traps: "Apprendre les pourriels reçus sur des adresses pièges",
        spam_rbl:
          "Signalements de listes noires requis pour apprendre un pourriel (0 : désactivé)",
        min_ham: "Bons messages requis avant l’entraînement",
        min_spam: "Pourriels requis avant l’entraînement",
        samples: "Échantillons d’entraînement conservés : %{count}",
      },
      words: {
        level: {
          error: "Erreur",
          warn: "Avertissement",
          info: "Information",
          debug: "Débogage",
          trace: "Trace",
        },
        result: { pass: "Réussi", fail: "Échec" },
        disposition: {
          none: "Aucune",
          quarantine: "Quarantaine",
          reject: "Rejet",
        },
      },
      logs: {
        level: "Niveau",
        all: "Tous",
        error: "Erreurs",
        warn: "Avertissements",
        info: "Informations",
        debug: "Débogage",
        filter: "Filtrer les journaux",
        filter_placeholder: "Filtrer par texte",
        apply: "Filtrer",
        empty: "Aucune ligne ne correspond.",
        partial:
          "La recherche porte seulement sur les %{count} dernières entrées.",
        unavailable_title: "Journaux indisponibles",
        unavailable:
          "Le serveur de messagerie ne répond pas : ses journaux ne peuvent pas être lus pour le moment.",
        retry: "Réessayer",
      },
      certs: {
        names: "Noms d’hôte",
        issuer: "Émetteur",
        expiry: "Expiration",
        state: "État",
        valid: "Valide",
        expiring: "Expire bientôt",
        expired: "Expiré",
        not_yet: "Pas encore valide",
        empty: "Aucun certificat.",
        days_left:
          "%{smart_count} jour restant |||| %{smart_count} jours restants",
        days_ago:
          "expiré depuis %{smart_count} jour |||| expiré depuis %{smart_count} jours",
        acme: "Renouvellement automatique (ACME)",
        acme_detail:
          "Renouvelé %{before} avant l’expiration, vérification %{challenge}",
      },
    },
  },
};
