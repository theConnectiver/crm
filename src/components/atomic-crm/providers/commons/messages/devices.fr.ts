// Texts of the Appareils screen: its title, tabs and the parts that changed
// with the Atomail rebuild. The app password and ICS texts that did not
// change stay under `crm.phones` and `crm.ics_feed`.
export default {
  crm: {
    devices: {
      title: "Appareils",
      subtitle:
        "Les téléphones se synchronisent en IMAP, CalDAV et CardDAV. Il n'y a pas d'ActiveSync.",
      sections: "Sections",
      tabs: {
        guide: "Guide Apple",
        passwords: "Mots de passe d'application",
        ics: "Abonnement à l'agenda",
      },
      passwords: {
        active_title: "Mots de passe actifs",
        empty: "Aucun mot de passe d'application.",
      },
    },
  },
};
