# CrewLocal technical runbook

## Production host

Use one Linux instance with Node.js 24 or newer, npm, and a local persistent filesystem that supports SQLite locking. Mount the persistent volume at `/var/lib/crewlocal` before startup. The app user needs write access to that directory and to the SQLite file and its WAL/SHM sidecars. Run a single app process on loopback behind an HTTPS reverse proxy. Keep the application port private.

Keep production environment values in a service secret store or an owner-readable file outside the repository, such as `/etc/crewlocal/pilot.env`. Supply them at runtime and for migration or provisioning. Build from a checkout with no production secret files and no production environment exported. Avoid shell tracing when using credentials.

| Variable | Production value |
| --- | --- |
| `BETTER_AUTH_URL` | Exact public HTTPS origin, for example `https://pilot.example.com`, without a path |
| `BETTER_AUTH_SECRET` | Stable, random secret of at least 32 characters |
| `CREWLOCAL_PILOT_MODE` | `1` |
| `CREWLOCAL_DB` | Absolute SQLite path on the mounted volume, such as `/var/lib/crewlocal/pilot.sqlite` |
| `PORT` | Private loopback port, defaults to `3000` |
| `CREWLOCAL_OPERATOR_FEE_INR` | Optional fixed INR fee, defaults to zero |

Generate the secret using a password manager or a cryptographic random generator. Changing the auth secret invalidates existing sessions, so keep it stable across releases and restores.

## Build, migrate, start

In the release directory, such as `/opt/crewlocal/current`:

```sh
npm ci --include=dev
npm run build
```

Before upgrading, stop the current service and take a backup as described below. As the app user, with the volume mounted and the runtime environment file readable:

```sh
umask 077
node --env-file=/etc/crewlocal/pilot.env scripts/database.mjs migrate --pilot
node --env-file=/etc/crewlocal/pilot.env scripts/start-pilot.mjs
```

The startup command also runs idempotent migrations before serving. Run it under a service manager for restarts and monitoring. With the same environment supplied by your service manager, `npm start` calls the same launcher. The plain Next.js command used by local regression tests bypasses this pilot launcher.

A minimal systemd unit, assuming Node is on the service PATH and the environment file is readable by `crewlocal`:

```ini
[Unit]
Description=CrewLocal pilot
After=network.target
RequiresMountsFor=/var/lib/crewlocal

[Service]
User=crewlocal
WorkingDirectory=/opt/crewlocal/current
EnvironmentFile=/etc/crewlocal/pilot.env
ExecStart=/usr/bin/env node scripts/start-pilot.mjs
Restart=on-failure
UMask=0077

[Install]
WantedBy=multi-user.target
```

Install as `crewlocal.service`, then run `sudo systemctl daemon-reload` and `sudo systemctl enable --now crewlocal`. Install an HTTPS proxy on the same host. A Caddy site example, using your actual domain and the same port as `PORT`:

```caddy
pilot.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

Point the pilot DNS name at that host, enable HTTPS with a trusted certificate, and verify the public origin matches `BETTER_AUTH_URL`. Check `curl --fail https://pilot.example.com/api/health`. The endpoint returns `status: "ok"` and the boolean `operatorExists` when the database is ready. A missing operator keeps HTTP 200 so an empty database can be provisioned. Database or configuration failures return 503.

## Provision the first operator

With Bash and the production runtime environment file, use the existing CLI script. Replace the name and email with the intended operator’s details. Enter the password via the hidden prompt.

```sh
read -rsp 'Operator password: ' crewlocal_operator_password
printf '\n'
printf '%s\n' "$crewlocal_operator_password" |
  node --env-file=/etc/crewlocal/pilot.env scripts/create-operator.mjs --first "Full Name" operator@example.com
unset crewlocal_operator_password
```

Run bootstrap from one trusted terminal at a time. A rerun with `--first` skips account creation if an operator exists. Check `/api/health` for `operatorExists: true`, then open **Pilot desk → Launch status** to verify the counts. Use the same sign-in page as other users. The signup form gives Customer or Worker access only. Confirm the operator can open **Pilot desk** and an ordinary account receives an access denial. No user accounts or demo jobs are created during migration.

## Backup and restore

The CLI uses SQLite’s Online Backup API to take a consistent snapshot, including committed data still in the WAL. It checks the resulting database and writes the snapshot to a new owner-only file. For a deployment rollback checkpoint, stop writes first so the snapshot records everything before the upgrade. Keep encrypted backups on storage separate from the mounted data volume.

```sh
node --env-file=/etc/crewlocal/pilot.env scripts/database.mjs backup /secure-backups/crewlocal-before-release.sqlite
node scripts/database.mjs restore /secure-backups/crewlocal-before-release.sqlite /var/lib/crewlocal/restored.sqlite
```

Use new destination paths. Do not copy the live main SQLite file by itself or merge a snapshot with old WAL/SHM files. To validate a restore, check the new database on an isolated instance, then verify known booking, room and settlement records. To switch production, stop the service, change `CREWLOCAL_DB` to the restored file, and restart with the intended release. Keep the original database for investigation.

There are no down migrations. Historical upgrades rebuild the application table when moving from job-level to role/shift-level applications or adding withdrawal state, and rebuild the notification table for pilot alert types. Restore the pre-release snapshot before rolling back across those schema changes. An old release may also ignore additive review, cancellation or ledger state even if it starts. Treat any rollback across a schema or workflow migration as requiring the pre-release snapshot. New writes after that snapshot won’t be in the restored database. Save a separate snapshot of the current state first so those changes can be reconciled.

## Troubleshoot

- **Startup fails or health returns 503.** Check `systemctl status crewlocal` and `journalctl -u crewlocal -n 50`. Verify the build exists, Node is version 24+, the configured origin is HTTPS, the volume is mounted, and the app user can write to the database directory. Check disk space, loopback port conflicts, and that no second process uses the same database. Run the explicit migration command if startup reports a schema or integrity failure. Do not print the environment file or include it in incident reports.
- **Sign-in or signup fails.** Verify the browser URL matches `BETTER_AUTH_URL`, the proxy forwards the host and HTTPS scheme. Test with an isolated account before rotating any credentials.
- **Booking stuck before Crew ready.** Check that the job is approved under **Pilot desk**. On **Staffing desk**, compare the confirmed count with headcount for each uncancelled role and shift. Offers are holds until accepted. Check expired offers, overlapping assignments, withdrawals, cancelled shifts and whether a shift has already started. If a shift ran short without a room, use **Manage attendance** from the staffing desk to close it and reconcile it.
- **After backup, restart or restore.** Recheck health, sign in, open a known booking’s original room URL as an authorized member, and review its settlement. A completed room remains read-only.

## Vercel

Vercel functions have no shared persistent SQLite file. CrewLocal can run its Next.js routes and Better Auth directly on Vercel using a remote libSQL database. libSQL keeps the SQLite schema and existing SQL transactions, so the move preserves booking IDs and room URLs without translating the entire storage layer to PostgreSQL. Booking writes acquire the database write transaction with `BEGIN IMMEDIATE` before checking capacity, overlaps, cancellation status, or balances. Better Auth uses a separate connection to the same database through Kysely.

### Configure an isolated preview

1. In Turso, create a dedicated preview database. A new database receives only schema migrations. For a historical import, use an isolated, authorized copy as described below. Generate a database token scoped to that preview database.
2. In the Vercel project use the repository root, Next.js preset, Node.js **24.x**, install command `npm ci --include=dev`, and the checked-in `npm run build:vercel` build command. Clear `CREWLOCAL_UPSTREAM_URL` in Preview to run the app directly. Vercel starts its own Node.js functions. Use the same fixed branch-preview HTTPS alias for browser access and `BETTER_AUTH_URL`.
3. Set these values in the **Preview** environment, scoped to the pilot preview branch if other previews exist:

   | Variable | Value |
   | --- | --- |
   | `CREWLOCAL_DATABASE_URL` | Preview database's `libsql://` URL |
   | `CREWLOCAL_DATABASE_TOKEN` | Token for that database |
   | `BETTER_AUTH_URL` | Exact HTTPS preview alias, without a path |
   | `BETTER_AUTH_SECRET` | Stable random secret of at least 32 characters |
   | `CREWLOCAL_PILOT_MODE` | `1` |
   | `CREWLOCAL_OPERATOR_FEE_INR` | Optional fixed fee, defaults to zero |

4. From a trusted local shell load matching preview environment values from a private file outside the checkout. Run `node --env-file=/secure/crewlocal-preview.env scripts/database.mjs migrate-hosted`. For the first operator, use the password-on-stdin provisioning command above with that preview environment file. The hosted migrations run explicitly, never during a Vercel build or request.
5. Sign in with an authorized Vercel account, link the existing project with `vercel link`, and run `vercel deploy` from the release checkout. Open the configured alias and check `/api/health` for HTTP 200 and `status: "ok"`. Check Customer or Worker signup without a code and the three role flows with disposable accounts. Redeploy the preview using the same database and alias, then reopen the original room and settlement. Reserve the Production environment and `vercel deploy --prod` for a separately approved release.

HTTP 503 with `setup_required` means the runtime settings are missing or invalid. HTTP 503 with `unavailable` means the configuration passed validation but the database could not be queried with the required schema. Check the database URL, token, and migration status. If this project previously used the upstream rewrite, clear that variable in the target environment before the direct deployment. Keep Vercel and database tokens and account credentials in private storage.

### Move an existing SQLite pilot

1. For a rehearsal, take a consistent snapshot into a private directory. For a cutover, pause writes before snapshotting, and keep the old app and database available for rollback. Run `node --env-file=/secure/crewlocal-old.env scripts/database.mjs backup /secure/source.sqlite`.
2. Migrate only a new copy: `node scripts/database.mjs restore /secure/source.sqlite /secure/import.sqlite`, then `CREWLOCAL_DB=/secure/import.sqlite node scripts/database.mjs migrate`. Run the latter with any hosted database environment variables unset.
3. Import the migrated file into a **new** Turso database using `turso db create crewlocal-pilot-import --from-file /secure/import.sqlite`. Create a token for the new database and put its credentials in the private environment file. Run `node --env-file=/secure/crewlocal-preview.env scripts/database.mjs migrate-hosted` and `node --env-file=/secure/crewlocal-preview.env scripts/validate-hosted-copy.mjs /secure/import.sqlite` before any hosted test writes. The validator checks foreign keys and all rows per table, including IDs and account and settlement records, without printing their contents.
4. Smoke-test with the target environment's authorized accounts and compare a known booking, room URL, and settlement. Switch traffic only after validation and authorization. Preserve the original snapshot. Before rolling back after new writes, export or preserve the hosted state and reconcile those writes before restoring service on the old database.

For hosted backups, create a separate database from a point-in-time copy using `turso db create crewlocal-restore-check --from-db crewlocal-pilot --timestamp <UTC_TIMESTAMP>`. Confirm retention for the selected plan. Restore to a new database and verify using an isolated deployment before changing any live environment variables. The local SQLite backup command is for the filesystem deployment.

Official references: [Vercel filesystem guidance](https://vercel.com/kb/guide/is-sqlite-supported-in-vercel), [Turso transaction modes](https://docs.turso.tech/sdk/ts/reference), [Turso import and point-in-time restore](https://docs.turso.tech/cli/db/create).

## Render

[Deploy CrewLocal to Render](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FAniruddhAlexanderKumar%2Fcrewlocal). Sign in, connect GitHub if asked, and review the price shown before approving the Blueprint. It uses a paid Starter service and a persistent disk. The free service does not support that disk.

Render builds the app, generates the auth secret, and keeps SQLite at `/var/data/crewlocal.sqlite`. Startup creates the database if needed. Open the service's HTTPS link once Render reports it is live. Use that link directly. The app uses Render's assigned HTTPS origin automatically. Set `BETTER_AUTH_URL` explicitly only when switching to a different public domain.

For the first operator, run the operator command from this runbook in the service's **Shell**, omitting `--env-file=/etc/crewlocal/pilot.env` because Render already provides the environment. A Render deployment starts with a fresh database unless you restore an existing backup into its disk.

## Installable app and WhatsApp

Use HTTPS for the web app manifest and service worker. Browsers that provide a native install prompt show **Install CrewLocal**. On iOS use Safari’s Add to Home Screen option. The service worker only caches the generic offline page. To retire the service worker, first deploy a replacement at the same URL that clears the CrewLocal cache and unregisters itself, then remove its registration from the app.

Set `CREWLOCAL_OPERATOR_WHATSAPP` to the operator's approved business number in international format, digits only, to show the customer contact link. Unset the variable to hide that link. CrewLocal's share action opens WhatsApp with a draft. The operator chooses whether and where to send it.

## Phone sign-in and sign-up

Create a Twilio Verify service with SMS and six-digit codes enabled. In Twilio, enable SMS for the destination countries you serve and keep Fraud Guard enabled. Store the following values in the app server's private environment:

- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_VERIFY_SERVICE_SID`

For hosted libSQL, run `npm run db:migrate:hosted` with the target database credentials before enabling phone authentication. The SQLite server applies the migration when it opens its database. Restart or redeploy after configuring the variables. Both account pages show **Continue with phone number** when all three values are configured.

Phone sign-up creates a Customer or Worker account after code verification. Phone sign-in uses the number verified during phone sign-up. Use email to access an existing email account or an operator account. For a deployment smoke test, use a number you control and confirm it receives a code, can create an account, and can sign in again after signing out.
