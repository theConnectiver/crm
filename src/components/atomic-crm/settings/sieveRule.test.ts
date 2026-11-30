import { describe, expect, it } from "vitest";
import { buildSieve, emptyRule, isRuleComplete, parseRule } from "./sieveRule";
import type { Rule } from "./sieveRule";

const rule = (over: Partial<Rule> = {}): Rule => ({
  ...emptyRule(),
  conditions: [{ field: "from", operator: "contains", value: "boss@x.test" }],
  actionValue: "Work",
  ...over,
});

describe("rule to Sieve script", () => {
  it("files the matching mail into the chosen folder and requires fileinto", () => {
    const script = buildSieve(rule());

    expect(script).toContain('require ["fileinto"];');
    expect(script).toContain(
      'if allof (header :contains "from" "boss@x.test")',
    );
    expect(script).toContain('fileinto "Work";');
  });

  it("writes the rule so that the form can be filled again from the script", () => {
    const original = rule({
      mode: "anyof",
      conditions: [
        { field: "subject", operator: "not", value: 'say "hi"' },
        { field: "size", operator: "over", value: "5" },
      ],
      action: "reject",
      actionValue: "No thanks",
    });

    expect(parseRule(buildSieve(original))).toEqual(original);
  });

  it("escapes quotes and backslashes so a value cannot leave its string", () => {
    const script = buildSieve(
      rule({
        conditions: [
          { field: "subject", operator: "is", value: 'a" ; discard; "b\\' },
        ],
      }),
    );

    expect(script).toContain('"a\\" ; discard; \\"b\\\\"');
  });

  it("treats a typed star as a star, not as a wildcard, in a starts-with test", () => {
    const script = buildSieve(
      rule({
        conditions: [{ field: "subject", operator: "starts", value: "a*b" }],
      }),
    );

    expect(script).toContain(':matches "subject" "a\\\\*b*"');
  });

  it("turns a size in megabytes into kilobytes", () => {
    const script = buildSieve(
      rule({
        conditions: [{ field: "size", operator: "over", value: "2,5" }],
      }),
    );

    expect(script).toContain("size :over 2560K");
  });

  it("needs no require line to discard", () => {
    const script = buildSieve(rule({ action: "discard" }));

    expect(script).not.toContain("require");
    expect(script).toContain("discard;");
  });

  it("does not read a script written elsewhere as a rule", () => {
    expect(parseRule('require "fileinto";\nfileinto "X";')).toBeNull();
    expect(parseRule("# cosmo-rule:v1 {not json")).toBeNull();
  });

  it("is incomplete while a condition or a needed action value is empty", () => {
    expect(isRuleComplete(rule())).toBe(true);
    expect(isRuleComplete(rule({ actionValue: " " }))).toBe(false);
    expect(isRuleComplete(rule({ action: "seen", actionValue: "" }))).toBe(
      true,
    );
    expect(
      isRuleComplete(
        rule({ conditions: [{ field: "to", operator: "is", value: "" }] }),
      ),
    ).toBe(false);
  });
});
