# Internal CRM

A private CRM for one user: a spreadsheet and Kanban interface over contacts
owned by a Stalwart mail server, configurable at runtime and operated through an
OpenAPI surface. It is a fork of [Atomic CRM](https://github.com/marmelab/atomic-crm)
(MIT, Marmelab). Provenance and the review of the upstream tree are in
[UPSTREAM.md](./UPSTREAM.md); the licence notice is in [NOTICE](./NOTICE) and
[LICENSE.md](./LICENSE.md).

The product definition is in [docs/PRD.md](./docs/PRD.md) and the work breakdown in
[docs/MISSION.md](./docs/MISSION.md). Architecture decisions are in [adr/](./adr/).

The migration away from the upstream Supabase stack is in progress: the backend
sections below describe the code as it is until those parcels land.

## No telemetry, no third-party calls

The application sends nothing to Marmelab or any other third party: the usage
beacons, favicon lookups and Gravatar lookups of upstream are removed. Avatars and
logos are only shown when they are local (`data:`, `blob:` or same origin);
otherwise initials are shown. A unit test fails if rendering the app issues a
request to another host.

## Development

Requirements: Make, Node 24 LTS, Docker (still needed by Supabase until it is removed).

```sh
make install   # install dependencies
make start     # start the stack and the Vite dev server
make stop      # stop the stack
make test      # unit tests
make typecheck # TypeScript
make lint      # ESLint and Prettier
make build     # production bundle
```

Unit tests are named `*.test.ts` or `*.test.tsx` and live next to the code. End-to-end
specs live in `e2e/`.

## License

MIT, see [LICENSE.md](./LICENSE.md) and [NOTICE](./NOTICE).
