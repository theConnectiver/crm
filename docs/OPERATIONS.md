# Operations runbook (stub)

Scope: deploy and run the CRM image, back up and restore its database.

## What runs

One container (`Dockerfile`): the Fastify + SQLite server, which also serves the
built front. It runs as the non-root `node` user, listens on port 3000, keeps
all state in `/data` (SQLite file `/data/crm.db`) and answers `GET /healthz`.

## CI and release regime

Decisions E8 to E13 and O25 to O27 of `docs/PRD.md` (section 13) and the rows CI1 to CI5 of
`docs/MISSION.md` (Domain 20) define this regime.

Target regime (PRD E9, O26; MISSION CI1): a pull request into `dev` and a push to `dev` both run the
CircleCI light gate, scoped to the files changed (E10, E13). A fresh Haiku 5.5 test session checks each
pull request and is the fallback when CircleCI credits or minutes run out.

Known gap: `.circleci/config.yml` currently filters on the `dev` branch only, so pull requests get no
CircleCI run until parcel CI1b fixes the trigger.

### Lanes

| Lane | Where | What it runs | When it runs | Scope |
|---|---|---|---|---|
| Light | CircleCI, `.circleci/config.yml` (jobs `root`, `server`) | Lint, typecheck, unit tests, build, server typecheck and tests | Pull request into `dev` and push to `dev` (target; the trigger still filters on `dev`, see the known gap) | Files changed by the push (`scripts/ci/affected.ts`): the tests of those files and the tests that import them. A lockfile or configuration change runs typecheck and build only. A change under `docs/` only selects nothing and stays green |
| Heavy | GitHub Actions, `.github/workflows/heavy.yml` (CI4) | Docker build and smoke test, end-to-end suite | Manual `workflow_dispatch` only, never on push or pull request | Input `zone`: `docker`, `e2e` or `all`. Timeout 30 minutes or less, read-only permissions, actions pinned by SHA |
| Test session | Claude Code session, model Haiku 5.5, a new session for each pull request | Checks of the affected files, with a verdict in the pull request | Each pull request into `dev`. It is the fallback when CircleCI credits or minutes run out | Declared in the pull request body (see below) |

No secret is used by the light lane: CircleCI holds no context, and builds of forks are off.

### Who does what

Pull request into `dev`:

1. The author branches from `origin/dev`, runs the checks of the affected files, and opens the
   pull request into `dev`. The body lists the acceptance criteria with the test that proves each one,
   and a "Security review" section when external content was read or reused.
2. CircleCI runs the light gate on the pull request (target regime; see the known gap above). A fresh
   Haiku 5.5 test session (one session per pull request, never the session that wrote the change)
   checks the affected files and gives a verdict in the pull request. A red verdict blocks the merge.
3. The pull request body declares the test session: its verdict, the commands it ran, and, when
   CircleCI credits or minutes are exhausted, the reason.

Push to `dev`:

1. CircleCI runs the light gate on the pushed head, scoped to the files the push changed.
2. A red run is fixed by a new commit or pull request into `dev`. Force-pushing `dev` is not allowed.

Heavy run:

0. The CircleCI heavy lane (`heavy-docker`, `heavy-e2e`) starts by itself on every push to `dev`. On
   any other branch, start a pipeline through the CircleCI API with `run_heavy=true` (and
   `heavy_zone`). A nightly schedule is not configured in the repository: it needs the CircleCI UI.
1. A person or the orchestrator dispatches `heavy.yml` with `zone` set (`docker`, `e2e` or `all`), on
   `dev`. Before a promotion, the full end-to-end suite runs on demand, because scoping to modified
   files can miss a regression in an untouched module (risk R16).
2. The run ends by itself (30 minutes at most). A failed run blocks the promotion until it is fixed.

Promotion `dev` to `main`:

1. Only the principal orchestrator promotes, and only when the light lane is green on the `dev` head
   and any heavy run required above is green.
2. Before the promotion reaches production, the database is backed up on the production host:
   `docker compose exec crm node src/ops/backup.ts backup` (see "Backup on demand"), and the
   attachments folder is copied with it (see "Attachments").
3. Production is deployed from `main` only. The Dokploy application tracks `main`. Merges into `dev`
   deploy nothing.
4. After the deploy, check `GET /healthz` and run the smoke test (see "Deploy with Dokploy").

## Deploy with Dokploy

1. Create a Dokploy application of type Compose from this repository, branch `main`
   (production deploys from `main` only; merges into `dev` deploy nothing),
   compose file `compose.yml`.
2. Set the environment variables below in Dokploy (never in the repository).
3. Deploy. The container is healthy when `/healthz` answers `{"status":"ok"}`.
   Monitoring must use `GET /healthz`: `HEAD /healthz` answers 401.
4. Run the smoke test from the host: `node scripts/smoke.ts http://127.0.0.1:3000`.

`compose.yml` publishes only `127.0.0.1:${CRM_PORT:-3000}:3000` and carries no
Traefik labels: Traefik runs on the host network and routes by file.

## Session secret

`SESSION_SECRET` is optional. When it is unset or empty, the server uses the file
`session-secret` in the folder of `DATABASE_PATH` (for example `/data/session-secret`):

- If the file is absent, the server creates it on first start with 32 random bytes
  (64 hex characters), mode `0600`, written to a temporary file then renamed into place.
  The value is never logged; the log only states the path.
- If the file exists, it is reused on every restart, so sessions survive a restart.
- If the file exists but is empty, too short (under 32 characters) or holds several
  lines, the server refuses to start and names the file. Fix it, or delete it to
  generate a new secret (this ends all current sessions).
- If `SESSION_SECRET` is set, it takes priority and the file is ignored.

The file lives on the same volume as the database, so it is backed up with it. Keep
that backup private: anyone with the secret can forge a session.

## Assistant connection (AI-1, AI-6)

Settings, super-admin only: model address, access key, granted scopes, on/off switch.

- The model address may be a private host (localhost, LAN, VPN). This is deliberate:
  the owner runs the model on their own network, so the server does not block
  private addresses for this one outbound call.
- The key is sealed with a key derived from the session secret. **Rotating
  `SESSION_SECRET` (or deleting the `session-secret` file) makes the stored key
  unreadable**: the owner must enter it again in Settings. The connection test then
  reports that no readable key is stored.
- "Tester la connexion" sends one `GET <address>/models` with the stored key and a
  5 second timeout. It answers ok or a fixed error message; the key is never echoed.
- While the assistant is disabled the server refuses to start assistant work (HTTP 409).

## Web Push keys

`VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` are optional. When both are unset or empty, the
server uses the file `vapid-keys.json` in the folder of `DATABASE_PATH` (for example
`/data/vapid-keys.json`):

- If the file is absent, the server creates it on first start with a fresh P-256 key pair
  (base64url `publicKey` and `privateKey`), mode `0600`, written to a temporary file then
  renamed into place. The values are never logged; the log only states the path.
- If the file exists, it is reused on every restart, so push subscriptions survive a restart.
- If the file exists but is not valid JSON, lacks a key, or its private key does not derive
  its public key, the server refuses to start and names the file. Fix it, or delete it to
  generate a new pair.
- If both variables are set, they take priority and the file is ignored. If only one is set,
  the server refuses to start and names the missing one.
- Rotation: delete the file and restart. The new public key invalidates every existing push
  subscription; users must enable notifications again.

The file lives on the same volume as the database, so it is backed up with it. Keep that
backup private: anyone with the private key can send pushes as this server.

## Environment variables

Names are read by `server/src/config.ts`. Secrets are set only in Dokploy.

| Variable | Required | Secret | Meaning |
|---|---|---|---|
| `SESSION_SECRET` | no | yes | At least 32 characters. Unset: read or created in `session-secret` next to the database (see below) |
| `STALWART_SERVICE_TOKEN` | no | yes | JMAP service token |
| `STALWART_INTERNAL_URL` | no (required once the Stalwart client ships) | no | Internal base URL of Stalwart on the external network, for example `http://172.30.251.10:8080`. Never the public URL |
| `STALWART_ADMIN_KEY` | no (required once the Stalwart client ships) | yes | Administration API key of Stalwart, restricted to `172.30.251.0/24`. Held in Dokploy only (see below) |
| `VAPID_PUBLIC_KEY` | no | no | Web Push public key (base64url, 65 bytes). Set both keys or neither: unset, a pair is read or created in `vapid-keys.json` next to the database (see Web Push keys) |
| `VAPID_PRIVATE_KEY` | no | yes | Web Push private key (base64url, 32 bytes). Set together with the public key. Held in Dokploy only; never in the repo, logs or `config.js` |
| `VAPID_SUBJECT` | no | no | Contact for push services, `mailto:` or `https:` URL. Default: `mailto:` plus `SUPER_ADMIN_EMAIL` |
| `SUPER_ADMIN_EMAIL` | no | no | Email of the super admin, `admin@cosmohpi.com` by default. Set in the `users` table at the first successful login of any user (any other holder of the role loses it) |
| `SUPER_ADMIN_ACCOUNT_ID` | no | no | Stalwart account id stored for the super admin when its row is created (`g` by default) |
| `STALWART_LOGIN_CLIENT_ID`, `STALWART_LOGIN_REDIRECT_URI` | no | no | OAuth client registered at Stalwart for the login check (`crm-login`, `http://127.0.0.1:9/crm-login`). The redirect is never followed |
| `STALWART_AUTH_FAILURE_CAP` | no | no | Failed sign-ins the CRM may send to Stalwart per sliding 24 h (40; Stalwart bans at 100) |
| `STALWART_NETWORK` | no | no | Name of the external Docker network that joins the CRM to Stalwart (default `compose-program-online-driver-noyjjt_stal-net`) |
| `STALWART_URL`, `EGRESS_ALLOWED_HOSTS` | no | no | Stalwart base URL and the only hosts the server may call |
| `API_PUBLIC_URL` | no | no | Public origin of the CRM API, shown as the API address on the AI access page, without a trailing slash (`https://crm.cosmohpi.com` by default in `compose.yml`). Unset: the page reports that the address is not configured |
| (none: fixed in code, `server/src/net/dnsEgress.ts`) | no | no | The only non-HTTP egress: the administration DNS check queries the system resolver for MX and TXT records of names inside a managed domain, 3 s timeout, one try. Open UDP and TCP 53 to the resolver for it; without it the check reports `error` and nothing else fails |
| `SESSION_IDLE_MINUTES`, `SESSION_MAX_HOURS` | no | no | Session limits (30 and 12) |
| `BACKUP_INTERVAL_HOURS`, `BACKUP_KEEP`, `BACKUP_DIR` | no | no | Backup schedule in hours (24; `0` disables), backups kept (7), folder (`backups` next to the database, `/data/backups`) |
| `ATTACHMENTS_DIR`, `ATTACHMENTS_MAX_BYTES` | no | no | Folder of uploaded files (`/data/attachments`, created 0700, files 0600) and the largest accepted upload in bytes (26214400, 25 MiB) |
| `MAIL_ATTACHMENT_MAX_BYTES`, `MAIL_MAX_RECIPIENTS` | no | no | Mail composer limits: the largest attachment the upload route accepts in bytes (26214400, 25 MiB) and the most recipients (To, Cc and Bcc together) of one message (100) |
| `LOG_LEVEL` | no | no | `info` by default |
| `CRM_PORT` | no | no | Host loopback port (3000) |

## Traefik file route

On the host, add a file route to Traefik's dynamic configuration (host name and
port are examples; the real host comes from OP2):

```yaml
http:
  routers:
    crm:
      rule: Host(`crm.example.com`)
      entryPoints: [websecure]
      tls: {}
      service: crm
  services:
    crm:
      loadBalancer:
        servers:
          - url: http://127.0.0.1:3000
```

### Client address and `TRUST_PROXY`

`TRUST_PROXY` is the number of trusted proxy hops in front of the server (an
integer, never `true`). The client address, used by every rate limit, is the
entry that many hops from the right of `X-Forwarded-For`: a forged left part
is ignored. Default: 1 when `NODE_ENV=production`, otherwise 0 (header
ignored). `compose.yml` sets `TRUST_PROXY=1` for Traefik. Keep the port bound
to loopback: a client that reaches the server directly could forge the header.

### Security headers

The server sets them itself (HSTS without `preload` or `includeSubDomains`, a
CSP with a nonce per HTML response, `no-store` except for `/assets/*`), so
Traefik needs no header middleware.

## Data

The named volume `crm-data` holds `/data`. Do not delete it: it is the database.

## Attachments

Uploaded files live in `ATTACHMENTS_DIR` (default `/data/attachments`, on the
`crm-data` volume), one file per upload, named by a random 128-bit identifier;
the original name, type and size are rows of the `attachments` table.
`POST /api/attachments` takes the raw file as body (write token or session),
`GET /api/attachments/<id>` serves it as a download with `nosniff`. A file is
deleted when no note, logo or avatar mentions it any more; a file two notes
share survives deleting one of them.

**The database backup below does not contain these files.** The attachments
folder must be backed up with the volume: copy `/data/attachments` together with
the newest `crm-*.db` (for example `rsync -a /data/attachments/ <backup-host>:...`
right after a backup). Files are never rewritten, so a plain copy is consistent;
a file uploaded after the database backup is merely an unreferenced extra on
restore, and a database row without its file answers 404 on download.

## Backup and restore

### What the server does

Unless `BACKUP_INTERVAL_HOURS=0`, the server takes an online backup of the
database every `BACKUP_INTERVAL_HOURS` hours (default 24) while it keeps serving.
It uses SQLite's backup API, so readers and writers are never blocked for the
whole copy. The first run happens at startup when there is no backup yet or the
newest one is older than the interval; otherwise one interval after the newest.

Each backup is written to `BACKUP_DIR` (default `/data/backups`) as
`crm-<UTC timestamp>.db`, for example `crm-20261129T101530123Z.db`. The file is
built under a `.tmp` name, checked with `PRAGMA integrity_check` (it must answer
`ok`), and only then renamed, so a backup file is never partial or unchecked.
A failed backup is logged (`scheduled backup failed`), leaves no file and does
not stop the schedule.

### Retention

After each backup the server deletes the oldest `crm-*.db` files beyond
`BACKUP_KEEP` (default 7). Other files in the folder are never touched. With
the defaults that is one week of daily backups.

The backups live on the same volume as the database (`crm-data`): they protect
against a bad write or a corrupt file, not against losing the volume or the
host. An off-server copy (target chosen in OP2) is added later; until then copy
the newest file by hand after important changes:

```sh
docker compose cp crm:/data/backups/<file> .
```

### Backup on demand

```sh
docker compose exec crm node src/ops/backup.ts backup
```

It prints the path of the new file and applies the same retention. It is safe
while the server runs.

### Restore

A restore replaces the database file, so the server must be stopped first. The
command refuses to run while a `-wal` or `-shm` file sits next to the database
(a clean stop removes them), and refuses a backup that fails `integrity_check`.

1. Stop the application: `docker compose stop crm`.
2. Restore (the variables are those of the deployment, `docker compose run`
   needs them too):
   `docker compose run --rm --no-deps crm node src/ops/backup.ts restore /data/backups/<file>`
3. Start it: `docker compose start crm`, then check `GET /healthz`.

The restored file is checked again before it replaces the database. The old
database is kept next to it as `crm.db.before-restore-<UTC timestamp>`; delete
it once the restore is confirmed. Restoring to a new file for inspection:
set `DATABASE_PATH` to a path that does not exist yet, then run the same
`restore` command.

If `restore` reports that the database is in use after a crash, start the
server once and stop it cleanly (it replays and removes the `-wal` file), then
retry.

### Rehearsal

`server/test/backup.test.ts` rehearses the whole cycle on every test run:
a backup under concurrent writes, a restore into a new file, equal row counts,
`integrity_check` returning `ok`, and retention removing the oldest files. Run
a real restore into a scratch path after each deployment change that touches
the database.

## Off-site backups

Off-site copies run on the host `cosmo-vps`, outside the CRM and Stalwart
containers, from `/root/.offsite`. They are separate from the on-volume backups
described above and protect against losing the volume or the host.

### Files

| File | Role |
|---|---|
| `offsite-backup.sh` | Copies the CRM database (`/data/crm.db`) |
| `offsite-stalwart.sh` | Archives Stalwart data and configuration |
| `restore-drill.sh` | Restore drill, monthly |
| `lib.sh` | Shared functions (encryption, upload, signing) |
| `offsite.log` | Log of every run and drill |

### Schedule (UTC)

| When | Job |
|---|---|
| 03:17 every day | `offsite-backup.sh` |
| 03:27 every day | `offsite-stalwart.sh` |
| 04:07 on the 1st of each month | `restore-drill.sh` |

### What is copied

- **CRM database.** `offsite-backup.sh` runs inside the CRM container. It takes
  a copy with the better-sqlite3 backup API (the database stays online), checks
  it with `integrity_check`, and gzips it.
- **Stalwart.** `offsite-stalwart.sh` archives `/opt/stalwart/data` and
  `/opt/stalwart/etc`. The Stalwart container is paused during `tar` so the
  archive is crash-consistent, then resumed.
- **Restore drill.** On the 1st of the month, `restore-drill.sh` fetches the
  latest object, decrypts it, runs `integrity_check` on the database, and
  compares row counts with the live database. The result goes to `offsite.log`.

### Encryption

- AES-256-CBC with PBKDF2 (200000 iterations), through `openssl`.
- The key file stays on the host.
- The key is escrowed write-once in the Cloudflare Workers KV namespace
  `cosmo-crm-backup-escrow`, under the key `enc-key`. Without this escrow a
  lost host means lost backups.

### Storage

- Cloudflare R2 bucket `cosmo-crm-backups` (region WEUR). Objects expire after
  120 days.
- Uploads go through the Worker `cosmo-crm-backup-sink` (workers.dev). Every
  request is signed with Ed25519. The signing key never leaves the host; the
  Worker holds only the public key. Unsigned requests get `401`.
- Uploads never overwrite an existing object.

### Limits

- The Worker accepts bodies up to about 100 MB.
- The scripts refuse archives over 95 MB. When the Stalwart archive grows past
  that, it must be split first (follow-up FOL-STW).

### Checking the off-site copies

```sh
tail -n 50 /root/.offsite/offsite.log
```

A line per run shows success or failure. A failed run also leaves no object in
R2. Read the last drill line before relying on the copies.

### Disaster restore (host lost)

Work from the Cloudflare account. You need the object key of the wanted backup
(the R2 dashboard lists them by date), the account's R2 access, and the
escrowed key.

1. Download the object from R2 (dashboard, or `wrangler r2 object get
   cosmo-crm-backups/<object-key> --remote --file <object-file>`).
2. Download the escrowed key from KV into a file that is not in any repository:
   `wrangler kv key get --namespace-id=<kv-namespace-id> enc-key > <key-file>`
   (or the KV dashboard). Keep the file out of git.
3. Restore the CRM database:

   ```sh
   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:<key-file> \
     -in <object-file> | gunzip > <restored-crm.db>
   sqlite3 <restored-crm.db> 'PRAGMA integrity_check;'   # must print ok
   ```

4. Restore the Stalwart archive:

   ```sh
   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:<key-file> \
     -in <object-file> | tar xz -C <restore-dir>
   ```

5. Put the restored files back on the new host with the CRM and Stalwart
   containers stopped, then start them and check `GET /healthz`. Delete the
   plain key and decrypted files once the restore is confirmed.

Placeholders: `<object-file>` and `<key-file>` are local paths you choose,
`<object-key>` is the R2 key, `<kv-namespace-id>` is the ID of the escrow
namespace, `<restored-crm.db>` and `<restore-dir>` are new, empty locations.

## Stalwart internal access

The CRM reaches Stalwart over Docker's internal network only, never through the
public address `https://mail.cosmohpi.com` (ADR-010).

### Network

`compose.yml` attaches the `crm` service to two networks: `default` (its own) and
`stalwart`, the external Docker network of the Stalwart stack
`compose-program-online-driver-noyjjt_stal-net`. The name comes from
`STALWART_NETWORK`, with that value as default. Docker must already have the
network before the stack starts; the stack does not create it.

Check the address the CRM container gets on that network (it must lie in
`172.30.251.0/24`, the range the administration key accepts):

```sh
docker inspect <crm-container> --format '{{json .NetworkSettings.Networks}}'
```

### Variables and the administration key

- `STALWART_INTERNAL_URL`: the internal URL, for example `http://172.30.251.10:8080`.
- `STALWART_ADMIN_KEY`: a key of the Stalwart administration account, created in
  Stalwart by the owner and restricted to `172.30.251.0/24`. It is set in Dokploy
  only: never in the repository, a commit, a log, a browser or a ticket. The
  owner rotates it. The V1 spike used a 3-hour key; the production expiry is the
  owner's decision.

Both variables are optional in `compose.yml` for now: unset, they are not passed to
the container, and the server does not use them yet.

### Stalwart ban (100 failed sign-ins in 24 hours)

Stalwart bans an address permanently after 100 failed sign-ins within 24 hours
(`x:Security`, `authBanRate` 100 per day, no `authBanPeriod`). The ban covers every
request from that address, administration calls included. The CRM calls Stalwart
from one address, so wrong passwords typed on the CRM login page can lock the CRM
out of Stalwart for every user (V1, A.5).

How to spot it:

- Stalwart answers 403, or drops connections, to every request from the CRM,
  administration calls included. The first answer may be 429.
- The CRM log shows Stalwart calls failing from every user at once.
- In Stalwart, the object `x:BlockedIp` lists the CRM address with reason
  `authFailure` and `expiresAt` null. `null` means the ban is permanent.

How to lift it:

1. Find the entry: list the `x:BlockedIp` objects (JMAP `x:BlockedIp/get`, or the
   Security list of the Stalwart administration interface).
2. Delete the entry for the CRM address only. Do not delete other addresses.
3. Check that a request from the CRM now answers (the V1 spike removed its entries
   by hand this way; the exact console path is to be confirmed on the server).
4. Find the cause in the CRM log (a brute-force attempt on the login page is the
   usual one) before the next attempt, and check the failure budget of the CRM
   login (ADR-010).

The owner decides the permanent ban setting (a finite `authBanPeriod`, a higher
`authBanRate`). Until then, this procedure is the only way out.

## Shared address book migration (C4, ADR-012)

One-time move of the CRM contacts from the service account's own address book
(account `g`) to the shared book "CRM contacts". It runs in production once,
after the C4 release is deployed, started by the operator. Never run it against
a Stalwart that is not the one the CRM is configured for. It needs
`STALWART_SERVICE_TOKEN`, `STALWART_INTERNAL_URL` and `STALWART_ADMIN_KEY`; it
calls only the internal Stalwart address and the configured Stalwart host.

What it does:

1. Counts, or (apply) creates the shared book with the administration key.
2. Copies each card of the account's own book into the shared book. A copy gets
   a deterministic `uid` derived from the source card id, so a rerun finds the
   copies and creates none twice.
3. Writes an audit entry (`entity` `contact_book`, cause `book-migration:start`
   with the old `stalwart_id` of every contact), then, in one transaction, a
   second entry (`book-migration:rewire`, old and new ids) before it rewires
   `contact_refs` (`stalwart_id`, `address_book_id`).
4. Merges nothing. Contacts that share the same first e-mail address (case
   ignored) are only listed (`mergeCandidates`, row ids) so a human decides.
   The only deduplication is "no card copied twice" (same source card, same
   `uid`).
5. Marks the migration complete and clears the sync state, so the next sync pass
   is a full read of the shared book. From then on the sync reads only that book
   and the write-through creates cards in it (`activeSharedBookId`).

The cards in the account's own book are not deleted. They are the way back and
the owner removes them later by hand. Contacts, notes, tasks and deals of the CRM
are never deleted by the migration.

Dry-run first: it only counts and writes nothing, on Stalwart or in the database.

```sh
# Inside the CRM container. The command line is the only entry point:
# there is no HTTP route for the migration.
node src/stalwart/book-cli.ts --dry-run
node src/stalwart/book-cli.ts --apply
node src/stalwart/book-cli.ts --apply --allow-unmatched   # see unmatchedRows below
```

The answer is counts only: `status` (`dry-run`, `migrated`, `already-migrated`),
`sourceCards`, `toCopy`, `alreadyCopied`, `toRewire`, `mergeCandidates`,
`unmatchedRows`, `unmatchedRowIds`. A rerun after a complete run does nothing (`already-migrated`);
a rerun after an interrupted one finishes the job without copying a card twice.
A failure stops the run before the rewire: the mirror is unchanged. Back up the
database first (see "Backup on demand").

`--apply` refuses to start when `unmatchedRows` is above 0 and lists the ids; it
changes nothing then. Pass `--allow-unmatched` to go on after checking them.

Concurrency: a real run takes the lock `book-migration` (table
`operation_lock`, with an expiry of 30 minutes). While it is held the sync pass
skips its turn (it does not count as a failure) and a second migration is
refused. A run that died leaves the lock until it expires; the sync resumes by
itself after that.

`unmatchedRows` are mirror rows whose card is no longer in the account's own
book. The migration leaves them as they are; the next full sync removes them like
any contact that Stalwart no longer has (audited, held back above the safety
threshold). Check the count in the dry-run.

Sharing the book with a user account is not part of the migration: the helper
`shareBookWith` (`server/src/stalwart/sharedBook.ts`) grants read and write, and
the Administration module calls it when an account is created (AD1, AD3).
Warning: it reads the whole `shareWith` map of the book and writes it back. That
read-then-rewrite as an update of an existing book is not proven on Stalwart
1.2.1 (V1 tested `shareWith` only at creation): check the result on the real
server. Calls are serialised inside one process only.

### Login check and its failure budget (R1)

`POST /api/auth/login` (email, password, `totp` when asked) checks the credentials
with `POST /api/auth` on `STALWART_INTERNAL_URL`, then opens a CRM session for the
matching row of the `users` table. The former single sign-on login is removed (R2). The endpoint is the one
Stalwart's own sign-in page uses, not a documented API; the checks were made on
Stalwart 1.2.1 (V1).

Operator tasks:

1. Register an OAuth client at Stalwart (`x:OAuthClient`) with the client id and
   redirect URI above. The CRM sends them with a PKCE challenge, `state` and
   `nonce`; it never follows the redirect or redeems the code.
2. Accounts must exist as `users` rows (the Administration module creates them).
   A valid Stalwart account without a row is refused 401, and nothing is created.

Guards against the Stalwart ban:

- 10 attempts per account and per address in 15 minutes; the 11th gets 429.
- A CRM-wide cap of `STALWART_AUTH_FAILURE_CAP` failures in 24 h, kept in SQLite
  (`stalwart_auth_attempts`) so a restart does not reset it. Above it, login
  answers 503 without calling Stalwart, and the log shows
  `stalwart_auth_budget_exhausted`. An unknown account counts as a failure.
- At startup the CRM sends one wrong password for a random account; if Stalwart
  does not answer `failure`, the endpoint has changed: login answers 503 and the log
  shows `stalwart_login_canary_failed`. The canary counts as one failure. It runs at
  most once every 6 hours (time kept in `stalwart_login_canary`); a start inside that
  window reuses the last known result, so a restart loop does not spend the budget.
- A budget slot is given back only when nothing was sent to Stalwart (connection
  refused, DNS). A timeout, a status other than 200, an unreadable body or a
  connection cut after the send keeps it, because Stalwart may have counted a failure.

Residual risk: an anonymous client can exhaust the 40-failure budget with different
accounts and block all logins for 24 h; accepted trade-off against the permanent
Stalwart ban.

Alert: raise an alert on the log line `stalwart_auth_budget_exhausted` (level error,
fields `used` and `cap`); it means logins are refused with 503.

Resetting the budget to zero (only after checking Stalwart is not close to its own
100-failure ban, and that the burst is over):

```sh
sqlite3 "$DATABASE_PATH" "delete from stalwart_auth_attempts;"
```

No restart is needed: the count is read from the table on every attempt. To also
force a new canary at the next start: `delete from stalwart_login_canary;`.
- Stalwart does not refuse a TOTP code used twice: the rate limit is the only
  protection against replay.

## Calendar subscription feed (CA6)

`GET /api/feeds/ics/:token/calendar.ics` serves one account's events as read-only
iCalendar for a Google Calendar subscription. The token in the URL is the only
credential: one live token per account, stored as a SHA-256 digest (migration
`0019_ics_feed.sql`), shown once, revoked by replacing it or by the revoke button.

Known exposure, accepted for this feature:

- **Super-admin reach.** The super-admin can create a subscription link for any
  account (`POST /api/calendar/accounts/:accountId/ics-feed`) and then read that
  account's whole calendar through it. Creating a link revokes the account
  holder's previous link. This follows the rule that the super-admin reaches
  everything (PRD D2).
- **Private events are exported.** The feed writes every field of an event,
  including the ones of private events. Google ignores `CLASS`, so the subscriber
  sees the details. Treat the link as the full calendar.

Operator tasks: if a link leaks, revoke it from the account's page at once; the
holder then creates a new one and subscribes again.
