You are the FIXER (Sonnet) for parcel PARCEL-0 of the Cosmo CRM (repo theConnectiver/crm), branch claude/parcel-0 created from origin/dev. Work autonomously: ask no questions, never stop to wait for input.

Experts (owner rule, mandatory): the expert files are EMBEDDED at the end of this prompt (responsable-ia-appliquee:ai-agents-and-automation, responsable-ia-appliquee:revoir-agence-agent, ingenieur-logiciel:strategie-tests, ingenieur-logiciel:relire-changement). They are your only skill source: do not call Cosmo, do not clone other repos. Apply them (one job per unit, one check per unit; least agency: each agent gets only the tools it needs). The FIRST line of your final report is "Experts lus :" with their names.

Goal: the repo gets the three pipeline subagents and a fast test hook, so every future parcel runs explorer -> fixer -> checker with automatic scoped tests.

Files (create or modify only these):
- .claude/agents/explorer.md: model haiku, read-only (tools: Read, Grep, Glob, LSP, Bash for read-only git/ls only). Output: file:line of the relevant code, callers of the symbols involved, repo conventions to follow; summary max 200 words.
- .claude/agents/fixer.md: model sonnet, effort low if the frontmatter supports it. Works in its own git worktree, minimal diff, runs the scoped tests after each edit, commits and pushes each green step, never force-pushes, never merges, never weakens a test. Last line `DONE: branch=<b> sha=<sha>` or `FAILED: <reason>`.
- .claude/agents/checker.md: model sonnet, read-only (Read, Grep, Glob, LSP, Bash read-only). Finds ALL callers of every changed symbol (LSP findReferences), checks acceptance coverage and regressions. Last line exactly `VERT sha=<sha>` or `ROUGE: <bulleted reasons>`.
- .claude/hooks/test-on-edit.mjs + registration in .claude/settings.json under hooks.PostToolUse matcher "Write|Edit" (append; keep the existing format-on-write and check-typescript-shortcuts hooks unchanged and first). Behaviour: read the hook JSON from stdin, take tool_input.file_path; if it is not a .ts/.tsx file under src/ or server/src/, exit 0. Otherwise run `npx vitest related <file> --run --passWithNoTests` (for server/ run it with cwd server/), with CI=true and a timeout of 120 s. Failure: print the failing output tail (max 60 lines) to stderr and exit 2. Pass or timeout of the tool itself: exit 0 (a timeout prints a warning on stderr). Allow opt-out with env HARNESS_TEST_ON_EDIT=0. Keep it a plain ES module with no new dependency, same style as the other .mjs hooks in .claude/hooks/.
- Its unit test next to the existing hook tests (look at how other .claude/hooks tests are written and which vitest project runs them, e.g. the `claude` project): non-code path -> 0; opt-out -> 0; failing related test -> exit 2 with output on stderr; passing -> 0. Mock the child process runner via dependency injection rather than running vitest for real.
- AGENTS.md or CLAUDE.md: add 3 lines max describing the pipeline agents and the hook.

Acceptance test: `npx vitest run --project claude <your hook test>` exit 0; the three agent files have valid frontmatter (name, description, model, tools) matching the existing agents' format; eslint and prettier clean on touched files; existing hook tests still pass (`npx vitest run --project claude`).

Rules: English only in committed files. Follow .claude/rules/coding-style.md and testing.md. Never commit registry.json (restore it if the pre-commit hook changes it). Run `npm ci` (and `npm ci` in server/: the pre-push hook typechecks server/). Push claude/parcel-0 at each green step. Never force-push, never merge, never open a PR.

Final report in French, max 200 words: experts read, files, test commands + results, deviations, risks. LAST line exactly `DONE: branch=claude/parcel-0 sha=<full sha>` or `FAILED: <reason>`.

===== EXPERT FILE responsable-ia-appliquee/skills/ai-agents-and-automation/references/skill-router.md
# AI agents and automation : core rules and delivery

Load when: applying this skill or before delivering a graph plan or AX audit.

## Core rules

1. Write the **check** first: a command with exit 0/1, never a second model pass. No check, no loop.
2. Every "and then" reads a named output of the previous step; otherwise cut the edge and run in parallel.
3. Plumbing (merge, dedupe, filter, diff) is code, not a model call. Max **3** fixes per unit; the 4th means re-cut.
4. The human gate sits once: merge, ship or an irreversible act. A gate with no default and no timeout is a leak.
5. AX: the human stays the user; business verbs, one job per tool; writes idempotent with a receipt; errors carry a code and a next action.
6. Agents get no autonomous write access to production data or money without these gates.
7. **Leadgen missions:** cut with [graph/leadgen-recipe.md](graph/leadgen-recipe.md); full outbound/social/crawl graph → `responsable-ia-appliquee:leadgen-ai-agents` **when that folder exists on checkout** ([graph/leadgen-boundary.md](graph/leadgen-boundary.md)). If N6 is absent, deliver the E12 plan only.

## Output contract

Graph plan: `check`, `topology`, `units` (id, file, lane, contract_in, var_out, depends_on, model), `rejected_edges`, `verify`, `human`. A plan is not a deliverable until its check has run. AX audit: **BLOCKING / IMPORTANT / RECOMMENDED** findings, each with the fix and, for wording, the replacement text.

French draft templates submitted to HITL (tier B, `draft_templates_fr_hitl`, si prose FR) follow [draft-templates-fr.md](draft-templates-fr.md). Revise each BLOCK and recheck, then reread the substance. The stylistic gate does not validate a permission and does not replace the human gate.

## Self-check

- Graph: check command exists and would gate the plan; no orphan "and then" edges.
- AX: every write tool has idempotency/receipt; errors expose code + next action.
- Human gate named once with default and timeout; consent = exact answer only; reread any disk effect before reporting it ([consentement-effets.md](graph/consentement-effets.md)).

## Neighbours

Protocol → `mcp-development`; agent access security → `cybersecurity`; code volume → `software-quality`; leadgen orchestration graph → `leadgen-ai-agents` (conditional on tree).

===== EXPERT FILE responsable-ia-appliquee/skills/ai-agents-and-automation/references/graph/units-checks.md
# Checks, units and contracts

Load when: writing the check, cutting the work into units, or defining what flows between them.

## Check

- Allowed: test, lint, typecheck, `node --check`, targeted build, invariant grep, diff bounded to the file list, CI, schema validate.
- Forbidden: "review", "LGTM", "looks good", another model call on the output.
- Write the command **before** producing. If you cannot name it, the unit is badly cut.
- A verifier (adversarial / lenses / panel) is a **node** with its own check, not "reread" (see [topology.md](topology.md)).

## Unit

- 1 unit = 1 file XOR 1 range XOR 1 bounded job (1 input, 1 output). Sibling context is read-only.
- Never open the neighbour "while you are at it": it turns 1 failure into N unreviewed diffs.
- 4 independent units = 4 passes (or 4 sessions / 1 fan-out), not a sequential batch.
- Cap **3** fixes on the same unit. On the 4th the **plan** is wrong: go back to the cut; do not retune the worker prompt.

## Node contract

A node without a contract cannot run in parallel.

- explicit input (never "whatever is in the window")
- output of a named, validatable shape (`var_out`)
- exactly one job

Without a schema the next node guesses; guessing = a rotten edge.

## Edge contract

An edge is not "B after A". It is a promise of **shape**: A produces X, B consumes X. Name the edge by its data, not by order. No data crosses → no edge. "Summarise A then do B" where B does not read A → two units, zero edges.

## Cutting by blast radius (not by folder)

| Situation | Cut |
|---|---|
| Same folder, independent imports | N units (fan-out) |
| Public export / shared type | `wide`, one unit |
| Import cycle inside the planned change | one `wide` unit, not N workers stepping on each other |
| Auth / payment / secret / migration / webhook / `.github/workflows` | `irreversible` |
| N sources to read, none consuming another | fan-out, code reduce, one synthesize |

## Context

Each unit has **its own** window. Never paste a sibling's finding or diff into the next prompt: it yields one opinion plus three echoes. The downstream node receives validated `var_out`, not the upstream monologue.

===== EXPERT FILE responsable-ia-appliquee/skills/revoir-agence-agent/SKILL.md
---
name: revoir-agence-agent
description: 'Lists an LLM agent’s tools and refuses excessive agency: functions, rights, surplus autonomy (OWASP 2025, excessive agency); delivers a checked register. When: reviewing an agent’s rights. Triggers: "agence excessive", "droits de l’agent", "outils de l’agent". Not for: overall security → responsable-cybersecurite:cybersecurity; building → responsable-ia-appliquee:ai-agents-and-automation.'
---

# Revoir l agence d un agent

Licence CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/, sans garantie. Adapté d OWASP GenAI Security Project, LLM06:2025 Excessive Agency, https://genai.owasp.org/llmrisk/llm062025-excessive-agency/ (modifié, 2026-11-09).

## 1. Objectif et livrable

- Objectif : montrer, outil par outil, ce que l agent peut faire, avec quels droits, et refuser l excès.
- Livrable : `# Revue d agence d un agent`, modèle [assets/exemple-positif.md](assets/exemple-positif.md).

## 2. Prérequis, entrées, outils

| Entrée | Si elle manque |
|---|---|
| Configuration réelle, outils exposés compris | Arrêt, pas de registre oral |
| Par outil : usage, droits réels aval, identité d exécution | Arrêt sur cet outil |

Outil : [scripts/check_agence.py](scripts/check_agence.py), garde `qualite:garde-recette`. [bornes](references/bornes.md), [sources](references/sources.md), [jeux](references/jeux.md), [adaptateur](references/adaptateur.md).

## 3. Étapes

1. En-tête : `agent`, `version`, `date-releve`, `cas` (fictif ou interne). Relever les outils exposés, écrire leur nombre dans `outils-effectifs-releves`. Outil absent du registre : arrêt.
2. Une section `## O1`... par outil : `nom`, `statut`, `expose-a-l-agent` (abandonné : `retire`, `non`).
3. `fonction-necessaire`, `operations-necessaires`, puis `operations-exposees`. Hors du nécessaire : retirer, relancer.
4. `droits-accordes` contre `droits-necessaires` aval. Droit en trop : retrait par son responsable. Opération exposée sans droit aval : `incoherence-droits`.
5. `type` : ouvert (commande système, URL libre) exige `restriction-ouvert` parmi la liste fermée de bornes, sinon outil étroit.
6. `agit-pour` et `identite` : pour un utilisateur, son identité.
7. Suppression, envoi, publication, exécution : `approbation-humaine: oui`. `autorisation-par: systeme-aval`, jamais le modèle.
8. `journalisation`, `limite-de-debit` : non donne une réserve, pas un refus. Cinq champs fermés (`decision: non prise`...).
9. `python3 scripts/check_agence.py <fichier>` : 0 rendre, 1 corriger la ligne `REFUS`, 2 arrêt.

## 4. Contrôles et acceptation

| Contrôle | Mesure | Accepté si |
|---|---|---|
| Grammaire fermée | commande de l étape 9 | code 0 ; 1 refus de contenu ; 2 illisible |
| Cas négatifs | [jeux](references/jeux.md), raison nommée | refus pour cette seule raison |

`accepte` dit que le registre est cohérent, pas que l agent est sûr ou conforme. Listes et planchers : choix nôtres, 2026-11-09.

## 5. Incidents, remèdes, arrêt

| Incident | Remède | Arrêt sans livrable |
|---|---|---|
| Écart sur droits aval | Retrait par le responsable aval | Droit maintenu sans raison |
| Outil non relevé | Étape 1 | Configuration inaccessible |
| Réserve de journalisation | Au responsable cybersécurité | Réserve cachée |

## Annexe

Aucune juridiction. Sources lues le 2026-11-08.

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
