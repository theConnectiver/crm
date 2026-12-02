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
              message:
                "auth/actor is only importable from server/src/auth/ and server/src/stalwart/admin/; only auth/guard.ts may call issueActor.",
            },
            {
              regex: "(^|/)admin/key(\\.[cm]?[jt]s)?$",
              message:
                "stalwart/admin/key is only importable from server/src/stalwart/admin/ and config.ts.",
            },
            {
              regex: "(^|/)auth/guard(\\.[cm]?[jt]s)?$",
              importNames: ["authorizeOperator"],
              message:
                "authorizeOperator is only importable from server/src/stalwart/book-cli.ts.",
            },
            {
              regex: "(^|/)auth/guard(\\.[cm]?[jt]s)?$",
              importNames: ["authorizePushPoller"],
              message:
                "authorizePushPoller is only importable from server/src/push/.",
            },
            {
              regex: "(^|/)push/poller(\\.[cm]?[jt]s)?$",
              message: "push/poller is only importable from server/src/push/.",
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
            "ImportExpression[source.value=/(^|\\/)(auth\\/actor|auth\\/guard|admin\\/key)(\\.[cm]?[jt]s)?$/]",
          message:
            "auth/actor, auth/guard and stalwart/admin/key cannot be imported dynamically outside their folders.",
        },
        {
          selector: "ImportExpression:not([source.type='Literal'])",
          message: "Computed dynamic import specifiers are not allowed here.",
        },
      ],
    },
  },
  {
    // server/src: inline config comments cannot switch the rules above off.
    // Only server/src/auth/routes.ts uses one (an unused-vars disable), and it
    // is not a rule this section depends on, so it is excluded.
    files: ["server/src/**/*.ts"],
    ignores: ["server/src/auth/routes.ts"],
    linterOptions: { noInlineConfig: true },
  },
  {
    // auth/**: may import the actor type, never the key box, and only
    // guard.ts may produce an Actor.
    files: ["server/src/auth/**/*.ts"],
    ignores: ["server/src/auth/guard.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)(auth/)?actor(\\.[cm]?[jt]s)?$",
              importNames: ["issueActor"],
              message:
                "issueActor is only importable from server/src/auth/guard.ts: the guard is the only producer of an Actor.",
            },
            {
              regex: "(^|/)admin/key(\\.[cm]?[jt]s)?$",
              message: "server/src/auth/ cannot import the admin key box.",
            },
            {
              regex: "(^|/)(auth/)?guard(\\.[cm]?[jt]s)?$",
              importNames: ["authorizeOperator"],
              message:
                "authorizeOperator is only importable from server/src/stalwart/book-cli.ts.",
            },
            {
              regex: "(^|/)(auth/)?guard(\\.[cm]?[jt]s)?$",
              importNames: ["authorizePushPoller"],
              message:
                "authorizePushPoller is only importable from server/src/push/.",
            },
            {
              regex: "(^|/)push/poller(\\.[cm]?[jt]s)?$",
              message: "push/poller is only importable from server/src/push/.",
            },
          ],
        },
      ],
    },
  },
  {
    // auth/guard.ts: the one producer of an Actor; still never the key box.
    files: ["server/src/auth/guard.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)admin/key(\\.[cm]?[jt]s)?$",
              message: "server/src/auth/ cannot import the admin key box.",
            },
          ],
        },
      ],
    },
  },
  {
    // stalwart/admin/**: owns the key box and checks minted actors.
    files: ["server/src/stalwart/admin/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)(auth/)?actor(\\.[cm]?[jt]s)?$",
              importNames: ["issueActor"],
              message:
                "issueActor is only importable from server/src/auth/guard.ts: the guard is the only producer of an Actor.",
            },
            {
              regex: "(^|/)auth/guard(\\.[cm]?[jt]s)?$",
              importNames: ["authorizeOperator"],
              message:
                "authorizeOperator is only importable from server/src/stalwart/book-cli.ts.",
            },
            {
              regex: "(^|/)auth/guard(\\.[cm]?[jt]s)?$",
              importNames: ["authorizePushPoller"],
              message:
                "authorizePushPoller is only importable from server/src/push/.",
            },
            {
              regex: "(^|/)push/poller(\\.[cm]?[jt]s)?$",
              message: "push/poller is only importable from server/src/push/.",
            },
          ],
        },
      ],
    },
  },
  {
    // config.ts: boxes and redacts the key, never unwraps it, never sees actors.
    files: ["server/src/config.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)auth/actor(\\.[cm]?[jt]s)?$",
              message: "config.ts cannot import auth/actor.",
            },
            {
              regex: "(^|/)admin/key(\\.[cm]?[jt]s)?$",
              allowImportNames: ["AdminKey", "redactAdminKey"],
              message:
                "config.ts may import only AdminKey and redactAdminKey from the key box.",
            },
            {
              regex: "(^|/)auth/guard(\\.[cm]?[jt]s)?$",
              importNames: ["authorizeOperator"],
              message:
                "authorizeOperator is only importable from server/src/stalwart/book-cli.ts.",
            },
            {
              regex: "(^|/)auth/guard(\\.[cm]?[jt]s)?$",
              importNames: ["authorizePushPoller"],
              message:
                "authorizePushPoller is only importable from server/src/push/.",
            },
            {
              regex: "(^|/)push/poller(\\.[cm]?[jt]s)?$",
              message: "push/poller is only importable from server/src/push/.",
            },
          ],
        },
      ],
    },
  },
  {
    // The operator command is the only importer of authorizeOperator (auth/guard). It keeps the
    // other placement rules (actor, key box), static and dynamic.
    files: ["server/src/stalwart/book-cli.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)auth/actor(\\.[cm]?[jt]s)?$",
              message: "book-cli.ts cannot import auth/actor.",
            },
            {
              regex: "(^|/)admin/key(\\.[cm]?[jt]s)?$",
              message: "book-cli.ts cannot import the admin key box.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "ImportExpression[source.value=/(^|\\/)(auth\\/actor|admin\\/key)(\\.[cm]?[jt]s)?$/]",
          message:
            "auth/actor and stalwart/admin/key cannot be imported dynamically.",
        },
        {
          selector: "ImportExpression:not([source.type='Literal'])",
          message: "Computed dynamic import specifiers are not allowed here.",
        },
      ],
    },
  },
  {
    // push/**: the only importer of authorizePushPoller (auth/guard). It keeps the other
    // placement rules (actor, key box, authorizeOperator); the dynamic-import rules still apply.
    files: ["server/src/push/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)auth/actor(\\.[cm]?[jt]s)?$",
              message:
                "auth/actor is only importable from server/src/auth/ and server/src/stalwart/admin/; only auth/guard.ts may call issueActor.",
            },
            {
              regex: "(^|/)admin/key(\\.[cm]?[jt]s)?$",
              message:
                "stalwart/admin/key is only importable from server/src/stalwart/admin/ and config.ts.",
            },
            {
              regex: "(^|/)auth/guard(\\.[cm]?[jt]s)?$",
              importNames: ["authorizeOperator"],
              message:
                "authorizeOperator is only importable from server/src/stalwart/book-cli.ts.",
            },
          ],
        },
      ],
    },
  },
  {
    // Tests may build Actors (test/actor-factory.ts) but never use
    // authorizeOperator, which is reserved to book-cli.ts.
    files: ["server/test/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)auth/guard(\\.[cm]?[jt]s)?$",
              importNames: ["authorizeOperator"],
              message:
                "authorizeOperator is only importable from server/src/stalwart/book-cli.ts; tests use makeTestActor (test/actor-factory.ts).",
            },
            {
              regex: "(^|/)auth/guard(\\.[cm]?[jt]s)?$",
              importNames: ["authorizePushPoller"],
              message:
                "authorizePushPoller is only importable from server/src/push/; tests use makeTestActor (test/actor-factory.ts).",
            },
            {
              regex: "(^|/)push/poller(\\.[cm]?[jt]s)?$",
              message: "push/poller is only importable from server/src/push/.",
            },
          ],
        },
      ],
      "no-restricted-syntax": "off",
    },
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
