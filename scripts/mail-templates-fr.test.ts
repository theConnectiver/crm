import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Every automatic e-mail the repository still defines must read in French:
// the subject line of each [auth.email.template.*] block and its HTML body.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

const CONFIG_FILES = ["supabase/config.toml", "supabase/config.e2e.toml"];

// Common English words that must not reach a recipient. Matched as whole
// words, case-insensitive, so French words such as "mot de passe" pass.
const ENGLISH_WORDS =
  /\b(confirm|reset|invite|invited|your|you|magic link|password|change|welcome|hello|team|click|thanks|see you|the)\b/i;

type EmailTemplate = {
  config: string;
  name: string;
  subject: string;
  contentPath: string;
};

const templatesOf = (config: string): EmailTemplate[] => {
  const text = read(config);
  const blocks = text
    .split(/^\[/m)
    .filter((b) => b.startsWith("auth.email.template."));
  return blocks.map((block) => {
    const name = block.slice("auth.email.template.".length).split("]")[0];
    const subject = /^subject\s*=\s*"(.*)"/m.exec(block)?.[1] ?? "";
    const contentPath = /^content_path\s*=\s*"(.*)"/m.exec(block)?.[1] ?? "";
    return { config, name, subject, contentPath };
  });
};

const templates = CONFIG_FILES.flatMap(templatesOf);

describe("automatic e-mails of COSMO CRM", () => {
  it("declares at least the invitation and the recovery e-mail", () => {
    const names = templates
      .filter((t) => t.config === "supabase/config.toml")
      .map((t) => t.name);

    expect(names).toEqual(expect.arrayContaining(["invite", "recovery"]));
  });

  it.each(templates.map((t) => [`${t.config} ${t.name}`, t] as const))(
    "%s has a French subject naming COSMO CRM",
    (_label, template) => {
      expect(template.subject, template.name).not.toBe("");
      expect(template.subject, template.name).toContain("COSMO CRM");
      expect(template.subject, template.name).not.toMatch(ENGLISH_WORDS);
    },
  );

  it.each(templates.map((t) => [`${t.name} body`, t] as const))(
    "%s has a French HTML body with no English word",
    (_label, template) => {
      const path = template.contentPath.replace(/^\.\//, "");
      expect(existsSync(join(root, path)), path).toBe(true);
      const html = read(path);

      expect(html, path).toContain('<html lang="fr">');
      expect(html, path).not.toMatch(ENGLISH_WORDS);
    },
  );

  // Exact French wording the recipient reads, so a regression to English
  // (or a silently dropped sentence) fails here, not only a blacklist match.
  const EXPECTED: Record<string, { subject: string; bodyPhrases: string[] }> = {
    invite: {
      subject: "Invitation à rejoindre COSMO CRM",
      bodyPhrases: [
        "Nous vous invitons à rejoindre COSMO CRM",
        "Créer mon compte",
        "L'équipe COSMO CRM",
      ],
    },
    recovery: {
      subject: "Réinitialisation de votre mot de passe COSMO CRM",
      bodyPhrases: [
        "Nous avons reçu une demande de réinitialisation du mot de passe",
        "Réinitialiser mon mot de passe",
        "contactez tout de suite",
      ],
    },
  };

  const checked = templates.filter((t) => t.config === "supabase/config.toml");

  it.each(checked.map((t) => [t.name, t] as const))(
    "%s subject reads exactly as the French wording",
    (name, template) => {
      expect(template.subject).toBe(EXPECTED[name].subject);
    },
  );

  it.each(checked.map((t) => [t.name, t] as const))(
    "%s body shows the French sentences the recipient must read",
    (name, template) => {
      const path = template.contentPath.replace(/^\.\//, "");
      const text = read(path).replace(/\s+/g, " ");

      for (const phrase of EXPECTED[name].bodyPhrases) {
        expect(text, phrase).toContain(phrase);
      }
    },
  );
});
