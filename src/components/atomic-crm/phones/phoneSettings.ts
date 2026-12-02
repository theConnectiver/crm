// What a phone needs to reach the server. Hosts and paths are fixed by the
// deployment (ADR-014: DAV under the CRM host, whose name is read from the address bar;
// mail on the mail host).

export const PHONE_SETTINGS = {
  dav: {
    calendarPath: "/dav/cal",
    contactsPath: "/dav/card",
    wellKnownCalendar: "/.well-known/caldav",
    wellKnownContacts: "/.well-known/carddav",
  },
  mail: {
    host: "mail.cosmohpi.com",
    imapPort: 993,
    smtpPort: 465,
  },
} as const;
