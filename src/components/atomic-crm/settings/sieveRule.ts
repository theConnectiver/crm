// A mail rule is one Sieve script (JMAP Sieve keeps one script per rule and one
// ACTIVE script per mailbox). The form builds the script text and writes the
// structured rule in a first-line comment, so the form can be filled again on
// the next edit. A script without that comment (written elsewhere) is edited
// as raw text and never rewritten by the form.

export const FIELDS = ["from", "to", "subject", "list-id", "size"] as const;
export type RuleField = (typeof FIELDS)[number];

export const OPERATORS = ["contains", "is", "starts", "not", "over"] as const;
export type RuleOperator = (typeof OPERATORS)[number];

export const ACTIONS = [
  "fileinto",
  "flag",
  "seen",
  "redirect",
  "reject",
  "discard",
] as const;
export type RuleAction = (typeof ACTIONS)[number];

export const MODES = ["allof", "anyof"] as const;
export type RuleMode = (typeof MODES)[number];

export type RuleCondition = {
  field: RuleField;
  operator: RuleOperator;
  value: string;
};

export type Rule = {
  mode: RuleMode;
  conditions: RuleCondition[];
  action: RuleAction;
  /** Folder, label, address or message; unused by "seen" and "discard". */
  actionValue: string;
};

const MARKER = "# cosmo-rule:v1 ";

/** The operators a field accepts: a size is only compared, text is matched. */
export const operatorsFor = (field: RuleField): readonly RuleOperator[] =>
  field === "size" ? ["over"] : ["contains", "is", "starts", "not"];

export const actionNeedsValue = (action: RuleAction): boolean =>
  action !== "seen" && action !== "discard";

export const emptyRule = (): Rule => ({
  mode: "allof",
  conditions: [{ field: "from", operator: "contains", value: "" }],
  action: "fileinto",
  actionValue: "",
});

/** A Sieve quoted string: only the backslash and the double quote are escaped. */
const quote = (text: string): string =>
  `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** A literal as the pattern of `:matches`, where `*` and `?` are wildcards. */
const literalPattern = (text: string): string =>
  text.replace(/[\\*?]/g, (c) => `\\${c}`);

const megabytes = (value: string): string => {
  const n = Number.parseFloat(value.replace(",", "."));
  return `${Math.max(1, Math.round(Number.isFinite(n) ? n * 1024 : 0))}K`;
};

const test = ({ field, operator, value }: RuleCondition): string => {
  if (field === "size") return `size :over ${megabytes(value)}`;
  const header = quote(field);
  switch (operator) {
    case "is":
      return `header :is ${header} ${quote(value)}`;
    case "starts":
      return `header :matches ${header} ${quote(`${literalPattern(value)}*`)}`;
    case "not":
      return `not header :contains ${header} ${quote(value)}`;
    default:
      return `header :contains ${header} ${quote(value)}`;
  }
};

const command = ({ action, actionValue }: Rule): string => {
  switch (action) {
    case "fileinto":
      return `fileinto ${quote(actionValue)};`;
    case "flag":
      return `addflag ${quote(actionValue)};`;
    case "seen":
      return `addflag ${quote("\\Seen")};`;
    case "redirect":
      return `redirect ${quote(actionValue)};`;
    case "reject":
      return `reject ${quote(actionValue)};`;
    default:
      return "discard;";
  }
};

const REQUIRES: Partial<Record<RuleAction, string[]>> = {
  fileinto: ["fileinto"],
  flag: ["imap4flags"],
  seen: ["imap4flags"],
  reject: ["reject"],
};

/** The full script of one rule, with its structured form in the first line. */
export const buildSieve = (rule: Rule): string => {
  const needs = REQUIRES[rule.action] ?? [];
  const lines = [`${MARKER}${JSON.stringify(rule)}`];
  if (needs.length > 0) {
    lines.push(`require [${needs.map(quote).join(", ")}];`);
  }
  lines.push(
    `if ${rule.mode} (${rule.conditions.map(test).join(", ")}) {`,
    `  ${command(rule)}`,
    "}",
    "",
  );
  return lines.join("\n");
};

const oneOf = <T extends string>(
  list: readonly T[],
  value: unknown,
): value is T => typeof value === "string" && list.includes(value as T);

/** The rule written in a script's first line, or null for any other script. */
export const parseRule = (script: string): Rule | null => {
  const first = script.split("\n", 1)[0] ?? "";
  if (!first.startsWith(MARKER)) return null;
  try {
    const raw = JSON.parse(first.slice(MARKER.length)) as Record<
      string,
      unknown
    >;
    const conditions = raw.conditions;
    if (
      !oneOf(MODES, raw.mode) ||
      !oneOf(ACTIONS, raw.action) ||
      typeof raw.actionValue !== "string" ||
      !Array.isArray(conditions) ||
      conditions.length === 0
    ) {
      return null;
    }
    const parsed: RuleCondition[] = [];
    for (const c of conditions as Record<string, unknown>[]) {
      if (
        !oneOf(FIELDS, c?.field) ||
        !oneOf(OPERATORS, c?.operator) ||
        typeof c?.value !== "string"
      ) {
        return null;
      }
      parsed.push({ field: c.field, operator: c.operator, value: c.value });
    }
    return {
      mode: raw.mode,
      action: raw.action,
      actionValue: raw.actionValue,
      conditions: parsed,
    };
  } catch {
    return null;
  }
};

/** Complete enough to be saved: every condition has a value, the action too when it needs one. */
export const isRuleComplete = (rule: Rule): boolean =>
  rule.conditions.length > 0 &&
  rule.conditions.every((c) => c.value.trim() !== "") &&
  (!actionNeedsValue(rule.action) || rule.actionValue.trim() !== "");
