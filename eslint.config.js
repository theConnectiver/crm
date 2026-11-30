// For more info, see https://github.com/storybookjs/eslint-plugin-storybook#configuration-flat-config-format
import storybook from "eslint-plugin-storybook";

import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx,mjs}"],
    ignores: ["**/node_modules/**", "**/dist/**", "**/.astro/**"],
    languageOptions: {
      ecmaVersion: 2020,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          varsIgnorePattern: "^_",
          argsIgnorePattern: "^_",
        },
      ],
      "no-console": ["error", { allow: ["warn", "error"] }],
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/consistent-type-imports": "warn",
    },
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    // Node server workspace: Node globals instead of browser ones.
    files: ["server/**/*.ts"],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // Placement rules for the Stalwart administration boundary. Regexes cover
    // relative paths with .ts, .js, .mjs or no extension. Static imports,
    // dynamic import() and re-exports are all checked by this rule.
    files: ["server/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)auth/actor(\\.[cm]?[jt]s)?$",
              message: "auth/actor is only importable from server/src/auth/.",
            },
            {
              regex: "(^|/)admin/key(\\.[cm]?[jt]s)?$",
              message:
                "stalwart/admin/key is only importable from server/src/stalwart/admin/.",
            },
          ],
        },
      ],
      // import() is not covered by no-restricted-imports: same paths, plus any
      // computed specifier (it could name either module).
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "ImportExpression[source.value=/(^|\\/)(auth\\/actor|admin\\/key)(\\.[cm]?[jt]s)?$/]",
          message:
            "auth/actor and stalwart/admin/key cannot be imported dynamically outside their folders.",
        },
        {
          selector: "ImportExpression:not([source.type='Literal'])",
          message: "Computed dynamic import specifiers are not allowed here.",
        },
      ],
    },
  },
  {
    // Allowed importers: the owning folders, config.ts (boxes the key at load),
    // admin/index.ts (checks minted actors) and tests.
    files: [
      "server/src/auth/**/*.ts",
      "server/src/stalwart/admin/**/*.ts",
      "server/src/config.ts",
      "server/test/**/*.ts",
    ],
    rules: { "no-restricted-imports": "off", "no-restricted-syntax": "off" },
  },
  {
    // Node scripts and Claude Code hooks. TypeScript files rely on the
    // compiler for undefined identifiers; plain JS needs no-undef back on.
    files: ["**/*.mjs"],
    languageOptions: {
      globals: globals.node,
    },
    rules: {
      "no-undef": "error",
    },
  },
  {
    files: [
      "src/components/admin/*.{ts,tsx}",
      "src/hooks/*.{ts,tsx}",
      "src/lib/*.{ts,tsx}",
    ],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "off",
    },
  },
  {
    files: ["src/components/ui/*.{ts,tsx}"],
    rules: {
      "react-refresh/only-export-components": "off",
      "@typescript-eslint/consistent-type-imports": "off",
    },
  },
  storybook.configs["flat/recommended"],
);
