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

~~- Fixed sidebar, 232 px wide, background `--sb`, 1 px right border.~~ *(superseded by the amendment of 2026-12-07)*
- Top of the sidebar: square logo 32 px, radius 8, background `--pr`; the name "Cosmo"; the domain as sub-title.
- Groups with a 12 px / 600 grey title:
  - "Messagerie": Courrier, Agenda, Contacts, Appareils.
  - "CRM": Entreprises, Affaires, Tâches, Étiquettes (the CRM tags, route `/tags`).
  - "Serveur": Domaines et comptes, Antispam et système (super-admin only).
  - "Outils": Accès IA (super-admin only), Réglages.
~~- Item: 40 px high, icon plus label 14 / 500; active item has background `--act` and weight 600.~~ *(superseded by the amendment of 2026-12-07)*
- Footer: round avatar 32 px, name, account email.
- Top bar: full-width command field (40 px, 1 px border, radius 8, "Aller à… ou lancer une commande") and one primary button that depends on the screen ("Nouveau message" on Courrier, "Nouvel événement" on Agenda, and so on).
- Below 768 px: the sidebar becomes one horizontal scrolling row; groups and footer are hidden; touch targets are 44 px. The same routes exist on desktop and on phone: one responsive shell, no separate mobile app.

## Grid and layout

- Page container `.pg`: padding 24 (16 on phone); columns use flex with wrapping; card areas use `grid auto-fit minmax(240px, 1fr)` with gap 16.
- Mail is three panes separated by 1 px rules: folders 224 px, list 340 px minimum, reading pane 440 px minimum.
- No frame around pages. Sections are separated by a 1 px `border-top` and 20 px of space; list rows by a `border-bottom`.

## Typography

~~- Inter 14 / 1.5. h1 22 / 600, h2 16 / 600, secondary text 12 to 13, monospace 12.5 for technical values.~~ *(superseded by the amendment of 2026-12-07)*

## Colour tokens

~~Light: `--bg #fff`, `--fg #09090b`, `--mu #52525b`, `--bd #e4e4e7`, `--sub #f4f4f5`, `--sb #fafafa`, `--act #ececee`, `--pr #18181b`, `--lk #1d4ed8`, `--ok #166534`, `--wn #92400e`, `--er #991b1b` (contrast >= 4.5:1 on tinted badges), `--ring #2563eb`.~~ *(superseded by the amendment of 2026-12-07)*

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

~~One background only.~~ *(superseded: see the amendment of 2026-12-07)* No card inside a card, no frame, shadow or distinct background nested in another frame. Focus is a 2 px `--ring` outline carried by the container (`:focus-within` on the field wrapper), never doubled on the inner control. Reduced motion is respected.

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

## Amendment 2026-12-07: premium visual language

Owner verdict on the flat zinc look: "nothing is high-end". Parcel UP-1 replaces the flat rules marked "superseded" above. Tokens live in `src/index.css` (light and dark). Product frame: B2B CRM, mail and calendar for a small French company; premium and calm.

**Surfaces (replaces "one background only").** The page is a calm canvas (`--canvas` `#f6f6fa`, dark `#0b0b10`). A tile is one raised surface (`--bg`, radius 16, 1 px `--border` at 60 %, `--elev-1`). A tile never holds another tile, frame or shadow: the one-surface rule now applies per tile. Tinted icon chips (`--brand-soft`) are glyph backgrounds, not surfaces.

**Colour.**
- Neutrals are cool-tinted: `--fg #0e0e16`, `--mu #595968` (6.2:1 on the canvas), `--bd #e3e3ea`, `--sub #f1f1f6`, `--sb #fafafd`. Dark: `--bg #13131a`, `--fg #f5f5fa`, `--mu #a3a3b4`, `--bd #272731`.
- One brand accent: `--brand #5d55d6` (5.6:1 with white text), `--brand-strong #4a43c4`, `--brand-soft #eeedfc`. Dark: `#9e99f1`, `#c3c0f7`, `#24233f`. Used only for the primary button, the active nav item, icon chips, focus ring and the logo tile. `--primary` and `--ring` follow it. Toast stays neutral (`--toast-bg`).
- Semantic colours (`--ok`, `--wn`, `--er`, `--lk`) are unchanged.

**Elevation.** Four steps, cool-tinted, `--elev-1` to `--elev-4` (also `shadow-xs` to `shadow-lg`): tile, hover or command field, menu, dialog. Dark mode uses black at higher alpha.

**Radii and rhythm.** `--radius` 10 px; buttons and fields 10, tiles 16, chips 12, popovers 14. Spacing stays on the 4 px base; sections are 32 px apart on the Accueil, tiles 16 px.

**Type.** Inter. Body 14 / 400, labels 13-14 / 500, h2 16-20 / 600, KPI and h1 28-32 / 600 with tight tracking (`-0.02em`) and tabular figures. Group titles in the sidebar are 11 px / 500 uppercase, tracking `0.08em`. Bold is for headings only.

**Motion.** `--dur-fast` 120 ms (colour), `--dur-base` 200 ms (shadow, lift), ease `--ease-out`. Tile lift (`-2px`) only under `motion-safe`; the global reduced-motion rule still zeroes every transition.

**Shell.** Sidebar: top-to-bottom tint, 36 px gradient brand tile, 40 px items (regular grey, hover tint, active = brand-soft with 2 px brand bar and medium weight), 18 px icons, account footer in a raised pill. Top bar: command field 40 px with `--elev-1`, max 576 px, primary button with `--elev-2`.

**Accueil.** Greeting ("Bonjour, <prénom>") and today's date, then four KPI tiles (icon chip, label, 32 px figure, amount line), then two tiles side by side from 1024 px (tasks, activity); content up to 1280 px. An empty account shows a welcome tile: one invitation and three icon actions (new contact, company, deal), each with its tooltip. Empty states everywhere use a 48 px tinted icon chip, a 14-16 px medium title, and the next action when one exists.

**Unchanged rules.** French "vous", name "COSMO CRM", 44 px targets under 768 px, no confirmation dialogs, no keyboard shortcuts, contrast >= 4.5:1, routes and the four sidebar groups.

## Design screenshots (premium)

Fictional identity only (Camille Martin, camille.martin@exemple.fr) and fictional data. Regenerate with `npm run build` then `CHROMIUM_PATH=<chromium> node scripts/designShots.ts` (deviceScaleFactor 2).

- Deal edit window, widths 360, 390, 430 and 1440, light and dark: `docs/design/premium/deals/after-edit-<width>-<light|dark>.png`.
- AI access, API keys and approvals, widths 390 and 1440, light and dark: `docs/design/premium/ai-access/after-{ai-access,keys,approvals}-<width>-<light|dark>.png`. The `before-ai-access-*` files come from the previous build and already use only `example.test` identities.
