# AGENTS.md

## Project Overview

Atomic CRM is a full-featured CRM built with React, shadcn-admin-kit, and a Node/SQLite backend (`server/`). It provides contact management, task tracking, notes, email capture, and deal management with a Kanban board.

## Development Commands

### Setup
```bash
make install          # Install frontend dependencies
make start-app        # Start the Vite dev server (npm run dev)
cd server && npm install && npm start   # Install and start the backend
```

### Testing and Code Quality

```bash
make test             # Run unit tests (vitest)
make typecheck        # Run TypeScript type checking
make lint             # Run ESLint and Prettier checks
```

### Building

```bash
make build            # Build production bundle (runs tsc + vite build)
```

### Database Management

The database is SQLite (WAL mode), owned by `server/`. The schema is a chain of numbered SQL files in `server/migrations/` (`NNNN_name.sql`). `server/src/db/migrate.ts` applies them in order at startup, each in its own transaction; an applied file that changes is an error, so never edit an applied migration: add a new one.

```bash
cd server && npm run typecheck   # Type-check the backend
cd server && npm test            # Backend tests (replay the migration chain)
```

### Registry (Shadcn Components)

```bash
make registry-gen     # Generate registry.json (runs automatically on pre-commit)
make registry-build   # Build Shadcn registry
```

## Architecture

### Technology Stack

- **Frontend**: React 19 + TypeScript + Vite
- **Routing**: React Router v7
- **Data Fetching**: React Query (TanStack Query)
- **Forms**: React Hook Form
- **Application Logic**: shadcn-admin-kit + ra-core (react-admin headless)
- **UI Components**: Shadcn UI (`base-vega` style) + Base UI
- **Styling**: Tailwind CSS v4
- **Backend**: `server/` (Node, Fastify, SQLite in WAL mode; session login checked against Stalwart; REST API, attachments, MCP server)
- **Testing**: Vitest

### Directory Structure

```
src/
├── components/
│   ├── admin/              # Shadcn Admin Kit components (mutable dependency)
│   ├── atomic-crm/         # Main CRM application code (~15,000 LOC)
│   │   ├── activity/       # Activity logs
│   │   ├── companies/      # Company management
│   │   ├── contacts/       # Contact management (includes CSV import/export)
│   │   ├── dashboard/      # Dashboard widgets
│   │   ├── deals/          # Deal pipeline (Kanban)
│   │   ├── filters/        # List filters
│   │   ├── layout/         # App layout components
│   │   ├── login/          # Authentication pages
│   │   ├── misc/           # Shared utilities
│   │   ├── notes/          # Note management
│   │   ├── providers/      # Data providers (HTTP + FakeRest)
│   │   ├── root/           # Root CRM component
│   │   ├── sales/          # Sales team management
│   │   ├── settings/       # Settings page
│   │   ├── simple-list/    # List components
│   │   ├── tags/           # Tag management
│   │   └── tasks/          # Task management
│   └── ui/                 # Shadcn UI components (mutable dependency)
├── hooks/                  # Custom React hooks
├── lib/                    # Utility functions
└── App.tsx                 # Application entry point

server/
├── migrations/             # Numbered SQL migrations (source of truth for the schema)
├── src/                    # Fastify app: auth, records, attachments, mail, MCP, ops
└── test/                   # Backend tests
```

### Key Architecture Patterns

For more details, check out the doc/src/content/docs/developers/architecture-choices.mdx document.

#### Mutable Dependencies

The codebase includes mutable dependencies that should be modified directly if needed:
- `src/components/admin/`: Shadcn Admin Kit framework code
- `src/components/ui/`: Shadcn UI components

#### Configuration via `<CRM>` Component

The `src/App.tsx` file renders the `<CRM>` component, which accepts props for domain-specific configuration:
- `contactGender`: Gender options
- `companySectors`: Company industry sectors
- `dealCategories`, `dealStages`, `dealPipelineStatuses`: Deal configuration
- `noteStatuses`: Note status options with colors
- `taskTypes`: Task type options
- `logo`, `title`: Branding
- `lightTheme`, `darkTheme`: Theme customization

#### Runtime Configuration

Deployment settings (backend selection, API URL, etc.) are not inlined in the bundle, so one build can be deployed to any environment. The app reads them from `config` (`src/components/atomic-crm/root/config.ts`) from `window._atomicCrmConfig`, set by the `config.js` that `index.html` loads first. `scripts/renderRuntimeConfig.ts` renders that file from the `VITE_*` variables: its Vite plugin serves it in dev and writes it in builds, and deployments overwrite it with `node scripts/renderRuntimeConfig.ts dist/config.js`. Unit tests set `window._atomicCrmConfig` directly. To add a setting, add it to `RuntimeConfig` and to `ENV_KEYS` in that script; don't read `import.meta.env.VITE_*` directly.

#### Database Views

Complex queries are handled via database views to simplify frontend code and reduce HTTP overhead. For example, `contacts_summary` provides aggregated contact data including task counts.

#### Backend (`server/`)

The Fastify app in `server/src/` serves the REST API, session login (checked against Stalwart, see `server/README.md`), attachments, the MCP server and operations tooling (backup/restore). Access control is enforced in its routes.

#### Data Providers

Two data providers are available:
1. **HTTP** (default, `VITE_BACKEND=http`): talks to the `server/` backend
2. **FakeRest**: In-browser fake API for tests and demos, resets on page reload

When using FakeRest, database views are emulated in the frontend. Test data generators are in `src/components/atomic-crm/providers/fakerest/dataGenerator/`.

#### Filter Syntax

List filters follow the `ra-data-postgrest` convention with operator concatenation: `field_name@operator` (e.g., `first_name@eq`). The FakeRest adapter maps these to FakeRest syntax at runtime.

## Development Workflows

### Path Aliases

The project uses TypeScript path aliases configured in `tsconfig.json` and `components.json`:
- `@/components` → `src/components`
- `@/lib` → `src/lib`
- `@/hooks` → `src/hooks`
- `@/components/ui` → `src/components/ui`

### Adding Custom Fields

When modifying contact or company data structures:
1. Add a new numbered migration in `server/migrations/` (table changes, and the matching view such as `contacts_summary` or `companies_summary`)
2. Update the backend routes and tests in `server/src/` and `server/test/` if the field needs handling there
3. Update the CSV sample of the resource: `src/components/atomic-crm/contacts/contacts_export.csv`, `src/components/atomic-crm/dataImport/companies_sample.csv` or `src/components/atomic-crm/dataImport/deals_sample.csv`
4. Update the matching import function: `src/components/atomic-crm/contacts/useContactImport.tsx`, `src/components/atomic-crm/dataImport/useCompanyImport.ts` or `src/components/atomic-crm/dataImport/useDealImport.ts`
5. If using FakeRest, update data generators in `src/components/atomic-crm/providers/fakerest/dataGenerator/`
6. Don't forget the export functions
7. Don't forget the contact merge logic
8. If the new field stores uploaded attachment files, add its column to the references checked by `releaseUnreferenced` in `server/src/attachments/`, otherwise a file it shares with a note gets deleted when that note drops it

### Running with Test Data

Import `test-data/contacts.csv` via the Contacts page → Import button.

### Git Hooks

- Pre-commit: Automatically runs `make registry-gen` to update `registry.json`, then lints and formats the staged files (`eslint --fix`, `prettier --write`). The commit is rejected if ESLint reports errors or warnings.

### Accessing Local Services During Development

- Frontend: http://localhost:5173/
- Backend API: see `server/README.md` for the port and environment variables

## Important Notes

- The codebase is intentionally small (~15,000 LOC in `src/components/atomic-crm`) for easy customization
- Modify files in `src/components/admin` and `src/components/ui` directly - they are meant to be customized
- Unit tests can be added in the `src/` directory (test files are named `*.test.ts` or `*.test.tsx`)
- User deletion is not supported to avoid data loss; use account disabling instead
- Filter operators must be supported by the `filterAdapter` when using FakeRest
- `.npmrc` sets `min-release-age`, so npm refuses a version published too recently: never override it to install a fresher one
- Optional terse output for solo work: the `concise-dev` style ships at `.claude/styles/concise-dev.md`. To enable it just for yourself, copy it into `.claude/output-styles/` (or `~/.claude/output-styles/`) and run `/output-style concise-dev`, or set `"outputStyle": "concise-dev"` in your own `.claude/settings.local.json`. It is not enabled in the committed `settings.json`.

## Pipeline agents

- `.claude/agents/` has `explorer` (haiku, read-only scout), `fixer` (sonnet, minimal diff in its own worktree) and `checker` (sonnet, read-only VERT/ROUGE verdict); a parcel runs explorer, fixer, checker.
- The `test-on-edit` PostToolUse hook runs only the test files colocated with each edited `src/` or `server/src/` `.ts/.tsx` file (same directory, same basename with `.test.ts`/`.test.tsx`; a test file runs itself) within a 60 s budget, and exits 2 on failure. No colocated test: exit 0 at once.
- Full `vitest related` is not run by the hook (too slow); the checker and test steps run it. Opt out of the hook with `HARNESS_TEST_ON_EDIT=0`.
