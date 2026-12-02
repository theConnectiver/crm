# UI spec: Atomail visual language (Cosmo)

Date: 2026-11-30. Status: owner decision of 2026-11-30 (`docs/PRD.md` section 13, `docs/MISSION.md` "Amendment 2026-11-30"). Source: the owner-approved Atomail mockup (Claude design canvas, 8 screens), read as design data only; this file is the specification extracted from it. The mockup HTML is not copied into the repository.

Limit of the source: the mockup depends on a support script that is not available, so its renders show structure and styles with unresolved `{{ ... }}` placeholders instead of data. Labels, CSS and templates were read from its source. Every screen parcel therefore checks its result against this spec and against the mockup renders kept by the owner, outside the repository.

Adaptations decided on 2026-11-30 (they override the mockup):

- The brand shown in the app is "Cosmo" (the mockup says "Atomail"); the sub-title under it is the domain of the signed-in account.
- Login stays Stalwart (email, password, 6-digit code) on the CRM page only. No Pocket ID, no passkeys. The mockup lines "Connecté avec Pocket ID" and "Passkeys Pocket ID" are not reproduced; the sidebar footer shows the avatar, the name and the account email.
- The sidebar has four groups: Messaging, CRM, Server, Tools. The mockup has three; the CRM group (Companies, Deals, Tasks, Tags) is added.
- Every mockup screen is delivered with its real server function. The mockup banner "... seront remplacés par ceux de Stalwart" (sample data notice) is not used: nothing is shown that the server cannot do.
- All text is French (formal "vous"), whatever the browser language.

## Shell

- Fixed sidebar, 232 px wide, background `--sb`, 1 px right border.
- Top of the sidebar: square logo 32 px, radius 8, background `--pr`; the name "Cosmo"; the domain as sub-title.
- Groups with a 12 px / 600 grey title:
  - "Messagerie": Courrier, Agenda, Contacts, Appareils.
  - "CRM": Entreprises, Affaires, Tâches, Étiquettes (the CRM tags, route `/tags`).
  - "Serveur": Domaines et comptes, Antispam et système (super-admin only).
  - "Outils": Accès IA (super-admin only), Réglages.
- Item: 40 px high, icon plus label 14 / 500; active item has background `--act` and weight 600.
- Footer: round avatar 32 px, name, account email.
- Top bar: full-width command field (40 px, 1 px border, radius 8, "Aller à… ou lancer une commande") and one primary button that depends on the screen ("Nouveau message" on Courrier, "Nouvel événement" on Agenda, and so on).
- Below 768 px: the sidebar becomes one horizontal scrolling row; groups and footer are hidden; touch targets are 44 px. The same routes exist on desktop and on phone: one responsive shell, no separate mobile app.

## Grid and layout

- Page container `.pg`: padding 24 (16 on phone); columns use flex with wrapping; card areas use `grid auto-fit minmax(240px, 1fr)` with gap 16.
- Mail is three panes separated by 1 px rules: folders 224 px, list 340 px minimum, reading pane 440 px minimum.
- No frame around pages. Sections are separated by a 1 px `border-top` and 20 px of space; list rows by a `border-bottom`.

## Typography

- Inter 14 / 1.5. h1 22 / 600, h2 16 / 600, secondary text 12 to 13, monospace 12.5 for technical values.

## Colour tokens

Light: `--bg #fff`, `--fg #09090b`, `--mu #52525b`, `--bd #e4e4e7`, `--sub #f4f4f5`, `--sb #fafafa`, `--act #ececee`, `--pr #18181b`, `--lk #1d4ed8`, `--ok #166534`, `--wn #92400e`, `--er #991b1b` (contrast >= 4.5:1 on tinted badges), `--ring #2563eb`.

Dark: a full set exists in the mockup (`--bg #09090b`, `--fg #fafafa`, `--bd #27272a`, `--pr #fafafa`, and so on); the parcel UL0-1 derives every dark token and records it in `src/index.css`.

Four pastel pairs (blue, orange, turquoise, pink) for calendars and labels.

## Components

- Button: 40 px, radius 6, 1 px border. Variants: primary (filled `--pr`), ghost, danger (text `--er`), square icon button, small (32 px).
- Field: 40 px, radius 6. Search field with an icon. Checkbox 20 px inside a 44 px target.
- Tabs: underlined, 44 px, the active tab has a 2 px line.
- Badge: pill, 12 / 500, variants ok, warning, error.
- Table: rules only, header 12 / 600 grey.
- Dialog: 560 px, radius 8, one shadow; full screen on phone.
- Toast: dark, centred at the bottom.
- Empty state: centred, grey, 13 px.

## One-surface rule

One background only. No card inside a card, no frame, shadow or distinct background nested in another frame. Focus is a 2 px `--ring` outline carried by the container (`:focus-within` on the field wrapper), never doubled on the inner control. Reduced motion is respected.

## French labels (reused as they are)

Courrier, Agenda, Contacts, Appareils, Domaines et comptes, Antispam et système, Accès IA, Réglages, Nouveau message, Nouvel événement, Boîtes, Dossiers, Étiquettes, Adresses masquées, Recherche avancée, Archiver, Marquer lu, Pourriel, Invitations en attente (Accepter, Peut-être, Refuser), Carnets, Expéditeurs sans fiche, Importer vCard ou CSV, Télécharger le profil Apple, Mots de passe actifs, Enregistrements du serveur, Seuils, Toujours autoriser / bloquer, Apprentissage, Sauvegardes, Clés actives, Aucune clé., Règles, Sessions. Added by the CRM group: Entreprises, Affaires, Tâches.

## Mockup screens and the application screens they replace

| Mockup screen | Application route | Notes |
|---|---|---|
| Courrier (Main) | `/mail` | Folder administration moves into a per-folder menu; folder names come from the JMAP role (Réception, Envoyés, Brouillons, Corbeille, Pourriel) |
| Agenda | `/calendar` | "Mes agendas" with colours; month, list, week and day as tabs; short localized time zone list |
| Contacts | `/address-book` | Books and vCard or CSV import only once the server function exists (parcel CT2) |
| Appareils | `/devices` | Tabs; the ICS subscription (`/calendar-feed`) becomes a tab |
| Serveur, domaines et comptes | `/administration` | Tabs Vue d'ensemble, MX, SPF, DKIM, DMARC, MTA-STS, TLS-RPT; services, accounts, aliases, lists, queues |
| Serveur, antispam et système | `/system` | DMARC and TLS reports, thresholds, allow and block lists, learning, logs, backups, certificates |
| Accès IA | `/ai-access` | API address, active keys, action log, rights per domain |
| Réglages | `/settings` | Profile, signature, auto-reply, Sieve filters, theme, sessions |

## Screens the mockup does not have (derived in the same language)

Login, home, contact records (CRM), companies, deals, tasks and notes, tags, import, not-found page. Each follows the shell, grid, components and one-surface rule above. Deals keep a board whose columns come from the pipeline definition; lists are tables in the sense of the Components section.
