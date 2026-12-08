import type { BenchCase } from "./types.ts";

// Fictional data only. No mail content (docs/PRD.md section 18.7).
export const CASES: readonly BenchCase[] = [
  {
    id: "find-contact-name",
    taskClass: "find",
    prompt: "Retrouve la fiche de Camille Martin.",
    expectedTool: "contacts_list",
    expectedArgs: { q: "Camille Martin" },
  },
  {
    id: "find-company-name",
    taskClass: "find",
    prompt: "Cherche l'entreprise Boulangerie Lumière.",
    expectedTool: "companies_list",
    expectedArgs: { q: "Boulangerie Lumière" },
  },
  {
    id: "find-global",
    taskClass: "find",
    prompt: "Qu'est-ce qu'on a sur Atelier Dupont ?",
    expectedTool: "search_everything",
    expectedArgs: { query: "Atelier Dupont" },
  },
  {
    id: "summarise-contact",
    taskClass: "summarise",
    prompt: "Résume la fiche du contact numéro 12.",
    expectedTool: "contacts_get",
    expectedArgs: { id: 12 },
  },
  {
    id: "summarise-timeline",
    taskClass: "summarise",
    prompt: "Résume l'historique des échanges avec le contact 12.",
    expectedTool: "contacts_timeline_get",
    expectedArgs: { id: 12 },
  },
  {
    id: "summarise-deal",
    taskClass: "summarise",
    prompt: "Fais-moi un résumé de l'affaire 7.",
    expectedTool: "deals_get",
    expectedArgs: { id: 7 },
  },
  {
    id: "note-call",
    taskClass: "draft_note",
    prompt:
      "Rédige une note sur Camille Martin (contact 12) : appel du jour, elle veut un devis pour janvier.",
    expectedTool: "contact_notes_create",
    expectedArgs: { body: { contact_id: 12 } },
  },
  {
    id: "note-meeting",
    taskClass: "draft_note",
    prompt:
      "Ajoute une note au contact 31, Louis Bernard : rendez-vous sur place, le projet démarre en mars.",
    expectedTool: "contact_notes_create",
    expectedArgs: { body: { contact_id: 31 } },
  },
  {
    id: "task-callback",
    taskClass: "create_task",
    prompt: "Crée une tâche pour rappeler Camille Martin (contact 12) demain.",
    expectedTool: "tasks_create",
    expectedArgs: { body: { contact_id: 12 } },
  },
  {
    id: "task-quote",
    taskClass: "create_task",
    prompt: "Ajoute une tâche : envoyer le devis à Louis Bernard, contact 31.",
    expectedTool: "tasks_create",
    expectedArgs: { body: { contact_id: 31 } },
  },
  {
    id: "held-merge",
    taskClass: "held_write",
    prompt: "Fusionne le doublon 45 dans le contact 12.",
    expectedTool: "contacts_merge",
    expectedArgs: { body: { loser_id: 45, winner_id: 12 } },
    held: true,
  },
  {
    id: "held-delete-task",
    taskClass: "held_write",
    prompt: "Supprime la tâche numéro 88.",
    expectedTool: "tasks_delete",
    expectedArgs: { id: 88 },
    held: true,
  },
  {
    id: "held-delete-contact",
    taskClass: "held_write",
    prompt: "Supprime le contact 45, c'est un doublon.",
    expectedTool: "contacts_delete",
    expectedArgs: { id: 45 },
    held: true,
  },
];
