You are the EXPLORER (read-only) for parcel DS-4 of the Cosmo CRM (repo theConnectiver/crm, branch dev). Work autonomously: ask no questions. Do not edit, commit or push anything.

Experts (owner rule, mandatory): the expert files are EMBEDDED at the end of this prompt (designer-produit:ui-design, responsable-accessibilite:accessibility, ingenieur-logiciel:web-development, ingenieur-logiciel:strategie-tests). They are your only skill source: do not call Cosmo. The FIRST line of your report is "Experts lus :" with their names.

Parcel: Design · PageHeader et fiche détail unifiés
Planned files: layout/PageShell.tsx, contacts/, companies/, deals/ (show)
User story: En tant qu'utilisateur, je veux le même squelette sur contact, société et affaire, afin de trouver les actions au même endroit.
Acceptance: Étant donné une fiche, quand je l'ouvre, alors un h1 unique, un fil d'Ariane et des zones d'actions identiques apparaissent, largeur 1 280 px. Quand le nom est très long, alors il est tronqué avec infobulle. Couvre NAV-5.
Context: DESIGN.md (Tempo charter) is the design source of truth. misc/EmptyState, misc/LoadingState and ErrorState are the single async states (DS-5, merged). Other workers currently touch layout/navModel.ts, Sidebar.tsx, MobileTabBar.tsx (UX-4), deals/DealList*, DealColumn* (SPEED-3), dashboard/* (UX-5): flag any overlap.

Deliver, max 200 words plus a file list:
1. Exact file:line of the code to change and of the existing components to reuse (with their props).
2. Callers of every symbol the change will touch.
3. Conventions to follow (i18n message files, test style, existing patterns), with one file:line example each.
4. The minimal file list for the fixer, and the test files to create.
5. Risks and overlaps with the in-flight parcels above.

===== EXPERT FILE designer-produit/skills/ui-design/references/skill-router.md
# UI design : core rules and delivery

Load when: applying this skill or before delivering a design system or refinement pass.

Read the project's `PRODUCT.md` and `DESIGN.md` first when they exist.

## Core rules

- New surface: run the engine before choosing colours, fonts or style by instinct; use its output verbatim. Skip it for backend-only work, copy edits, or a complete system already given.
- The user's explicit choices and the brief win over the engine and over taste. Refinement preserves the incumbent; redesign replaces the look.
- Verify in bounded passes: build fully, one batched inspection (desktop and mobile), fix in one batch, at most one confirmation round.
- Tokens only for colour, spacing, radius, type and motion. Text contrast ≥ 4.5:1; honour `prefers-reduced-motion`; no emoji as icons.
- Zero engine results: say so and retry broader terms; never fall back silently to a generic default.
- Never repair drift in `PRODUCT.md` or `DESIGN.md` as a side effect: report it.

## Output contract

Design system: pattern, style, colour tokens, font pairing with import, effects, anti-patterns, checklist; persisted to `design-system/<project-slug>/MASTER.md` when the project spans sessions. Refinement: **BLOCKING / IMPORTANT / RECOMMENDED** findings and one batch of fixes. Data adapts the MIT-licensed "UI/UX Pro Max" database.

## Self-check

- Engine run for new surfaces (or skip reason documented).
- Contrast and reduced-motion rules applied.
- One batched fix round max unless user asked for more.

## Neighbours

Accessibility → `accessibility`; front code → `web-development`; mobile → `mobile-apps`; research → `ux-research`.

===== EXPERT FILE responsable-accessibilite/skills/accessibility/references/skill-router.md
# Accessibility : core rules and delivery

Load when: applying this skill or before delivering an audit, fix or declaration.

## Core rules

1. Use native HTML first. A native `button`, `a`, `input` or `dialog` comes with roles, states and keyboard behaviour; ARIA only repairs what HTML cannot express.
2. Every interactive element is operable by keyboard, has a visible focus indicator, and has an accessible name and role.
3. Meaning never depends on colour, shape or position alone; text contrast at least 4.5:1, large text and UI components at least 3:1.
4. Errors are identified in text, next to the field, and announced; forms keep the user's input.
5. Content reflows at 320 CSS px width without horizontal scrolling and survives 200 % text zoom.
6. Motion respects `prefers-reduced-motion`; nothing flashes more than three times in any second.
7. Automated tools find only part of the failures (commonly cited as a minority): always complete with manual keyboard and screen reader checks.
8. Accessibility is a requirement from the design phase, not a repair at the end; include it in every definition of done.

## Output contract

Audit: scope, target (WCAG 2.2 AA or RGAA 4.1), method, tools and versions, per-criterion results (pass, fail, not applicable), each failure with page, element, criterion, impact on users, and the fix; findings ranked **BLOCKING / IMPORTANT / RECOMMENDED**. Declaration: the statement of conformance status, known non-accessible content with reasons, and the feedback contact, written with `laws-fr` for the legal form.

## Self-check

- Target (WCAG 2.2 AA or RGAA) stated in the deliverable.
- Automated scan run; keyboard and screen reader passes completed for changed flows.
- Contrast, reflow (320 px / 200 % zoom) and reduced motion checked where UI changed.

## Neighbours

Visual design → `ui-design`; front-end code → `web-development`; native apps → `mobile-apps`; user testing with disabled users → `ux-research`.

===== EXPERT FILE responsable-accessibilite/skills/accessibility/references/criteria-checklist.md
# Criteria that most often fail

Load when: an audit or a build review needs the practical check and the fix for a criterion. Numbers are WCAG 2.2 success criteria; RGAA criteria map to them in the official RGAA-WCAG correspondence.

| Criterion | Level | Check | Typical fix |
|---|---|---|---|
| 1.1.1 Non-text content | A | every image, icon, chart and control has a text alternative of the right kind | `alt` by purpose; empty `alt` for decoration; text for charts plus a data table or summary |
| 1.3.1 Info and relationships | A | structure is in the code: headings, lists, tables, labels, groups | semantic elements; `th` with `scope`; `fieldset` and `legend` for groups |
| 1.4.1 Use of colour | A | state is not conveyed by colour alone | add text, icon or pattern to errors and states |
| 1.4.3 Contrast (minimum) | AA | text 4.5:1; large text (18 pt, or 14 pt bold) 3:1 | adjust tokens; check disabled text too, where it carries information |
| 1.4.4 Resize text | AA | text scales to 200 % without loss | relative units; no fixed heights on text |
| 1.4.10 Reflow | AA | content works at 320 CSS px wide without two-direction scrolling | fluid layouts; wrap tables or allow internal scroll |
| 1.4.11 Non-text contrast | AA | borders of inputs, icons that carry meaning and focus rings reach 3:1 | token for control borders and focus |
| 1.4.12 Text spacing | AA | no clipping when spacing is increased | avoid fixed heights and absolute positions on text |
| 2.1.1 Keyboard | A | every function works with keyboard; no trap | native controls; roving focus for composite widgets |
| 2.4.1 Bypass blocks | A | skip link or landmarks | "skip to main content" as first focusable element |
| 2.4.2 Page titled | A | unique, descriptive title per page | title from the page's subject, then the site name |
| 2.4.3 Focus order | A | order follows meaning | DOM order; avoid positive `tabindex` |
| 2.4.6 Headings and labels | AA | descriptive | rename vague headings and labels |
| 2.4.7 Focus visible | AA | a visible focus indicator on every focusable element | never `outline: none` without a replacement |
| 2.4.11 Focus not obscured (minimum) | AA | focused element not fully hidden by sticky headers or banners | scroll-padding; move sticky elements |
| 2.5.7 Dragging movements | AA | any drag has a single-pointer alternative | buttons for reorder, up and down |
| 2.5.8 Target size (minimum) | AA | targets at least 24 × 24 CSS px, or spaced | larger hit area via padding |
| 3.1.1 Language of page | A | `lang` set on `html` | set it; set `lang` on passages in another language |
| 3.2.6 Consistent help | A | help placed consistently across pages | one contact or help location |
| 3.3.1 Error identification | A | errors described in text | message names the field and the problem |
| 3.3.2 Labels or instructions | A | every field has a visible label | a `label` element tied to the input; format hints shown |
| 3.3.3 Error suggestion | AA | a fix suggestion when known | "use the format 12/03/2026" |
| 3.3.7 Redundant entry | A | do not ask again for data already given in the same process | prefill from earlier steps |
| 3.3.8 Accessible authentication (minimum) | AA | no cognitive test without an alternative | allow paste into password fields; allow password managers; offer a non-puzzle option |
| 4.1.2 Name, role, value | A | custom widgets expose name, role and state | native elements or correct ARIA with state updates |
| 4.1.3 Status messages | AA | status announced without moving focus | `role="status"` or `aria-live="polite"` regions |

## Quick triage order

1. Keyboard and focus (2.1.1, 2.4.7): a page the keyboard cannot use blocks everyone who depends on it.
2. Names and roles (4.1.2) and labels (1.3.1, 3.3.2): screen reader users hear the failure.
3. Contrast and reflow (1.4.3, 1.4.10): the most common failures in visual reviews.
4. Errors and forms (3.3.1, 3.3.3): the most common cause of abandoned tasks.

===== EXPERT FILE ingenieur-logiciel/skills/web-development/references/skill-router.md
# Web development : core rules and delivery

Load when: applying this skill or before delivering a build or review.

## Core rules

1. Choose the rendering mode by content, not fashion: content pages static or server-rendered; highly interactive app shells client-rendered on top of a server that answers in HTML or JSON.
2. Semantic HTML first; a native element before any ARIA or custom widget. Content must read and navigate without JavaScript.
3. Validate every input at the boundary (server side always); error responses have a stable shape and a human message.
4. Every mutating endpoint that a client may retry takes an idempotency key or is naturally idempotent.
5. Measure before optimising: field data (real users) decides; lab tools (Lighthouse) diagnose. Set a budget per page type and enforce it in CI.
6. Every external call has a timeout and a bounded retry; every log line can be correlated to a request.
7. Configuration comes from the environment; no secret or environment-specific value in code.
8. Every page has a title, a language, one `h1`, a visible focus state and a working keyboard path (see `accessibility`).

## Output contract

Build: architecture decision with its reason, the files, the checks run (types, tests, Lighthouse or budget result). Review: **BLOCKING / IMPORTANT / RECOMMENDED** findings, each with the location and the fix.

## Self-check

- Server-side validation on all inputs.
- Performance budget or field metrics cited if performance was in scope.
- Keyboard path and focus present on new interactive UI.

## Neighbours

PHP/Symfony → `symfony`; PWA → `pwa`; mobile → `mobile-apps`; Shopify → `ecommerce-shopify`; CMS → `cms-and-headless`; UI → `ui-design`; security → `cybersecurity`; tests → `software-quality`; hosting → `devops-and-hosting`; MCP → `mcp-development`.

===== EXPERT FILE ingenieur-logiciel/skills/web-development/references/front-end.md
# Front end

Load when: a page, component or front-end architecture is built, reviewed or refactored.

## Choosing the rendering mode

| Content | Mode | Why |
|---|---|---|
| Marketing, editorial, documentation | Static generation or server rendering | fast first paint, indexable without JavaScript, cheap to cache |
| Catalogue, account pages, search results | Server rendering with progressive enhancement | content first, interactivity added on top |
| Tool or dashboard used for hours | Client-rendered app on an API | state-heavy interaction justifies the JavaScript cost |
| Offline or installable | Add a service worker: see skill `pwa` | only when offline use is a requirement |

Ask first: which content must be indexed, how interactive is it, which devices and networks, who maintains it after the launch. The framework is the last decision, not the first.

## HTML

- Landmarks (`header`, `nav`, `main`, `footer`), one `h1` per page, headings in order without skipping levels for looks.
- Native controls: `button` for actions, `a` for navigation, `input` with a `label` for fields, `dialog` for modals where supported.
- `lang` on `html`; a meaningful `title` per page; `meta viewport` without `user-scalable=no`.
- Images: `alt` described by purpose (empty `alt=""` for decorative), explicit `width` and `height` to avoid layout shift.

## CSS

- Design tokens as custom properties on `:root` (colour, space, radius, type, motion); components consume tokens only.
- Layout with flexbox and grid; container queries for components that live in different columns; media queries for page-level breakpoints.
- Respect `prefers-reduced-motion`, `prefers-color-scheme`, and user text scaling: use relative units for type.
- No fixed heights on text containers; no layout built on absolute positioning where flow works.

## JavaScript

- Progressive enhancement: links and forms work before the script loads; the script upgrades them.
- Keep the critical path small: split by route, defer non-critical scripts, load components on interaction or visibility.
- One source of truth per piece of state; derive, do not duplicate. Server state (cache, revalidation) is not client state.
- Errors are visible: a failed request shows a message and a retry, never a blank area.

## Forms and states

- Label every field; validate on submit and on blur; error text next to the field and summarised at the top; keep the user's input after an error.
- Every async view has four states: loading (skeleton matching the final layout), empty (what to do next), error (what happened, how to retry), success.
- Autocomplete attributes on personal data fields; the right `type` (`email`, `tel`, `inputmode`).

## Texte et interaction (règles UX)

Provenance : idée de UI/UX Pro Max (Next Level Builder, MIT, commit lu f2cc365), règles réécrites ; source primaire pour l'IME : W3C UI Events (`isComposing`).

- **Entrée et composition IME** : dans un champ d'envoi, ignorer Entrée quand `event.isComposing` est vrai (repli : `event.keyCode === 229`). Conserver un bouton « Envoyer ». Vérifier à la main sous chaque OS (coréen, japonais, chinois). Positif : `if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) envoyer()`. Négatif : `if (e.key === 'Enter') envoyer()` (envoie un texte non finalisé).
- **Badges en direct** : un compteur ou statut qui change sans action de l'utilisateur est dans une région `aria-live="polite"` (`assertive` seulement pour une erreur bloquante). Positif : `<span aria-live="polite">3 messages</span>`. Négatif : badge mis à jour par script sans région live (invisible au lecteur d'écran).
- **Transitions annulables** : une transition déclenchée par l'utilisateur peut être interrompue (clic suivant, Échap) sans attendre sa fin ; respecter `prefers-reduced-motion`. Positif : transition CSS de 150 ms, état final appliqué si interrompue. Négatif : animation JS de 600 ms qui bloque les clics jusqu'à sa fin.
- **Jetons longs** : URL, identifiant, e-mail dans un conteneur étroit : `overflow-wrap: anywhere` (ou `word-break`), jamais de défilement horizontal de page. Négatif : une URL de 80 caractères qui déborde d'une carte mobile.
- **Texte essentiel jamais tronqué** : prix, date, statut, erreur ne se coupent pas par `text-overflow: ellipsis` ; on tronque un titre secondaire et on garde le texte complet accessible (`title`, détail). Négatif : « Livraison prévue le 12 nov… » sans l'année ni le statut.

## Internationalisation

- Externalise every user-facing string; plural and date formatting through the platform `Intl` APIs.
- Support right-to-left through logical CSS properties (`margin-inline-start`) rather than left/right.
- Set `lang` per language and provide `hreflang` for alternate language pages.

## Browser support

Write the support policy in the project's README: the supported browsers and versions, and the fallback when a feature is missing. Test the latest two versions of each major engine plus the oldest supported version.

===== EXPERT FILE ingenieur-logiciel/skills/strategie-tests/SKILL.md
---
name: strategie-tests
description: 'Defines the test strategy of an application or PR and returns a verifiable VERT or ROUGE verdict: levels, touched zones, mutation, pre-existing failure. When: choosing a change’s test levels. Triggers: "quels tests pour ce changement", "stratégie de test", "échec préexistant ou régression". Not for: Haiku session and instruction → ingenieur-devops:tests-haiku.'
---

# Stratégie de tests et verdict

## 1. Objectif et livrable
Choisir quoi tester, à quel niveau, puis rendre un verdict rejouable : `VERDICT : VERT au sha 1a2b3c4d` ou `ROUGE`, un tableau des contrôles et, si ROUGE, la cause exacte. Modèle : [exemple-positif-vert](assets/exemple-positif-vert.md).

## 2. Entrées, prérequis, outils
Dépôt, PR ou application, base, critères d’acceptation. Lecture seule : ni poussée ni fusion. Session et consigne : `ingenieur-devops:tests-haiku`. Écrire un test, prouver qu’il mord : `ingenieur-logiciel:software-quality`. Revue du code : `ingenieur-logiciel:relire-changement`.

## 3. Étapes
1. Noter le sha de la tête (8 premiers hexadécimaux) : « Tête avant ».
2. Classer le risque (probabilité × impact) et choisir les niveaux : [niveaux](references/niveaux.md).
3. Lister `git diff --name-only <base>...HEAD` ; ne tester que ces zones et leurs dépendants.
4. Nouvelle fonction : exiger le test d’acceptation écrit avant le code.
5. Lancer les contrôles ; rejouer chaque échec sur la base. Identique : « préexistant », non bloquant. Sinon : échoué.
6. Pour un test critique (argent, droits, perte de données), muter le code : le test doit passer au rouge ; sinon il ne prouve rien.
7. Relire le sha de la tête : « Tête après ». Différent de « Tête avant » : verdict nul, tout relancer.
8. Écrire le verdict ([verdict](references/verdict.md)) puis `python3 scripts/check_verdict.py <fichier>`.

## 4. Contrôles et acceptation
`check_verdict.py` : 0 accepté, 1 refusé, 2 fichier illisible. Refus : première ligne hors format, sha hors 8 hexadécimaux, tableau absent, VERT avec un contrôle échoué ou indisponible, ROUGE sans cause nommant le contrôle, têtes différentes, « Poussé » ou « Fusionné » autre que « non ». Règles : [regles](references/regles.md). Le script contrôle la forme du verdict, pas que les commandes ont tourné ni que le sha est celui de la tête réelle.

## 5. Incidents, remèdes, arrêt
- Test instable (même code, deux résultats) : 3 rejeux au plus, ROUGE s’il échoue encore ; jamais désactivé.
- Contrôle impossible : « indisponible », donc ROUGE, jamais VERT.
- Arrêt : base introuvable, ou auteur du code testé.

## Annexe
Carte : [niveaux](references/niveaux.md), [regles](references/regles.md), [verdict](references/verdict.md), [sources](references/sources.md), `scripts/check_verdict.py`. Exemples : dossier `assets/` ([vert](assets/exemple-positif-vert.md), [rouge](assets/exemple-positif-rouge.md), [sha court](assets/exemple-negatif-sha-court.md), [vert avec échec](assets/exemple-negatif-vert-avec-echec.md), [rouge sans cause](assets/exemple-negatif-rouge-sans-cause.md), [tête changée](assets/exemple-negatif-tete-changee.md), [préexistant sans base](assets/exemple-negatif-preexistant-sans-base.md), [poussé](assets/exemple-negatif-pousse.md)). Paramètres « nôtre » (2026-12-11) : format, sha de 8 hexadécimaux, 3 rejeux.

===== EXPERT FILE ingenieur-logiciel/skills/relire-changement/SKILL.md
---
name: relire-changement
description: 'Reviews a code change and returns a review sheet: description, design first, aspects, labelled comments, decision. When: a PR to review. Triggers: "relire cette PR", "revue de code", "donner un LGTM". Not for: writing the fix → ingenieur-logiciel:web-development; deciding architecture → architecte-solutions:enregistrer-decision; security audit → responsable-cybersecurite:revue-securite-diff.'
---

# Relire un changement

## 1. Objectif et livrable

- Objectif : décider si le changement améliore la santé du code, sans exiger la perfection.
- Livrable : `revue.md` au format de [assets/exemple-positif.md](assets/exemple-positif.md).
- Hors livrable : le correctif écrit à la place de l auteur, l audit de sécurité (`responsable-cybersecurite:cybersecurity`), le choix d architecture.

## 2. Prérequis, entrées, outils

| Entrée | Obligatoire | Si elle manque |
|---|---|---|
| Changement et sa description | oui | Arrêt : demander la description avant de lire le code |
| Guide de style du dépôt | non | Le style reste cohérent avec l existant ; un point hors guide est un nit |
| Date de réception | oui | Arrêt : le délai ne se calcule pas |

Contrôle : [scripts/check_revue.py](scripts/check_revue.py), garde `qualite:garde-recette`. Sources : [references/sources.md](references/sources.md).

## 3. Étapes

Les étapes numérotées sont dans [references/etapes.md](references/etapes.md). Auteur qui reçoit une revue : [references/recevoir-une-revue.md](references/recevoir-une-revue.md).

## 4. Contrôles et acceptation

| Contrôle | Fichier | Accepté si |
|---|---|---|
| Cas positif | [positif](assets/exemple-positif.md) | code 0 |
| Urgence | [urgence](assets/exemple-positif-urgence.md) | code 0 |
| Approuvé avec requis | [approuve-avec-requis](assets/exemple-negatif-approuve-avec-requis.md) | code 1, `décision` |
| Sans sévérité | [sans-severite](assets/exemple-negatif-sans-severite.md) | code 1, `severite` |
| Trop gros | [gros-changement](assets/exemple-negatif-gros-changement.md) | code 1, `taille` |
| Ton | [ton](assets/exemple-negatif-ton.md) | code 1, `ton` |
| Design tardif | [design-tard](assets/exemple-negatif-design-tard.md) | code 1, `ordre` |
| Lieu | [lieu](assets/exemple-negatif-lieu.md) | code 1, `lieu` |
| Bourrage | [bourrage](assets/exemple-negatif-bourrage.md) | code 1, `remplissage` |

Le script contrôle la forme, jamais le code. Ton, urgence, approbation en prose : heuristiques partielles, limites dans [sources](references/sources.md). Format fermé ; décision en liste fermée.

Prose FR : porte slopcheck-fr, catégorie B, [references/portee-prose.md](references/portee-prose.md). Verdict dans la livraison.

## 5. Incidents, remèdes, arrêt

Table des incidents, remèdes et arrêts : [references/incidents.md](references/incidents.md).

## Annexe

Pas de juridiction. Texte original en français, adapté de Google Engineering Practices, CC BY 3.0 ; modifications dans [sources](references/sources.md).
