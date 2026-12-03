# CrewLocal technical runbook

## Production host

Use one Linux instance with Node.js 24 or newer, npm, and a local persistent filesystem that supports SQLite locking. Mount the persistent volume at `/var/lib/crewlocal` before startup. The app user needs write access to that directory and to the SQLite file and its WAL/SHM sidecars. Run a single app process on loopback behind an HTTPS reverse proxy. Keep the application port private.

Keep production environment values in a service secret store or an owner-readable file outside the repository, such as `/etc/crewlocal/pilot.env`. Supply them at runtime and for migration or provisioning. Build from a checkout with no production secret files and no production environment exported. Avoid shell tracing when using credentials.

| Variable | Production value |
| --- | --- |
| `BETTER_AUTH_URL` | Exact public HTTPS origin, for example `https://pilot.example.com`, without a path |
| `BETTER_AUTH_SECRET` | Stable, random secret of at least 32 characters |
| `CREWLOCAL_PILOT_MODE` | `1` |
| `CREWLOCAL_PILOT_INVITE_CODE` | A separate random value of 16–256 characters, shared only with invitees |
| `CREWLOCAL_DB` | Absolute SQLite path on the mounted volume, such as `/var/lib/crewlocal/pilot.sqlite` |
| `PORT` | Private loopback port, defaults to `3000` |
| `CREWLOCAL_OPERATOR_FEE_INR` | Optional fixed INR fee, defaults to zero |

Generate the secret and invite separately using a password manager or a cryptographic random generator. Changing the invite code blocks new signups that use the old code. Existing accounts retain access. Changing the auth secret invalidates existing sessions, so keep it stable across releases and restores.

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

Point the pilot DNS name at that host, enable HTTPS with a trusted certificate, and verify the public origin matches `BETTER_AUTH_URL`. Check `curl --fail https://pilot.example.com/api/health`. The endpoint returns only `{"status":"ok"}` on readiness or a generic 503.

## Provision the first operator

With Bash and the production runtime environment file, use the existing CLI script. Replace the name and email with the intended operator’s details. Enter the password via the hidden prompt.

```sh
read -rsp 'Operator password: ' crewlocal_operator_password
printf '\n'
printf '%s\n' "$crewlocal_operator_password" |
  node --env-file=/etc/crewlocal/pilot.env scripts/create-operator.mjs "Full Name" operator@example.com
unset crewlocal_operator_password
```

Use the same sign-in page as other users. The signup form gives Customer or Worker access only, even with a valid invite. Confirm the operator can open **Pilot desk** and an ordinary account receives an access denial. No user accounts or demo jobs are created during migration.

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
- **Sign-in or signup fails.** Verify the browser URL matches `BETTER_AUTH_URL`, the proxy forwards the host and HTTPS scheme, and the invite is current. Test with an isolated account before rotating any credentials.
- **Booking stuck before Crew ready.** Check that the job is approved under **Pilot desk**. On **Staffing desk**, compare the confirmed count with headcount for each uncancelled role and shift. Offers are holds until accepted. Check expired offers, overlapping assignments, withdrawals, cancelled shifts and whether a shift has already started. If a shift ran short without a room, use **Manage attendance** from the staffing desk to close it and reconcile it.
- **After backup, restart or restore.** Recheck health, sign in, open a known booking’s original room URL as an authorized member, and review its settlement. A completed room remains read-only.

## Vercel

CrewLocal uses Node.js 24 and a SQLite database on a persistent, writable filesystem. Vercel builds the public entry point, while the single CrewLocal instance from the production steps above runs the application and owns the database. A local SQLite file in a Vercel function would be temporary and would not reliably share bookings or sessions across requests.

1. Build and start CrewLocal on a host with a persistent volume, using the production instructions above. Give that server a distinct, trusted HTTPS origin, such as `https://crewlocal-origin.example.com`. On that server set `BETTER_AUTH_URL` to the exact **public Vercel origin** used by browsers, such as `https://crewlocal-jsr.vercel.app`. Keep the SQLite path, auth secret, invite code, and pilot mode on the persistent server.
2. In Vercel, select Node.js 24.x and the repository root. Set the Production build environment variable `CREWLOCAL_UPSTREAM_URL` to the **persistent server’s HTTPS origin**, without a path. The repository’s `vercel.json` selects the Vercel build. Leave its build command in place and redeploy after changing the upstream.
3. Open the public Vercel origin and check `/api/health` returns 200 with `{"status":"ok"}`. Test an invite-only signup and sign-in using that origin. Use the same public origin for the session and browser links. If Vercel shows the setup page and health returns 503 with `setup_required`, the app is waiting for the upstream configuration or the rewrite is not reaching it.

Keep preview deployments unconfigured unless they have their own isolated persistent server and matching public preview origin. Do not reuse the production database for preview tests.

## Render

[Deploy CrewLocal to Render](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FAniruddhAlexanderKumar%2Fcrewlocal). Sign in, connect GitHub if asked, and review the price shown before approving the Blueprint. It uses a paid Starter service and a persistent disk. The free service does not support that disk.

Render builds the app, generates the auth secret and pilot invite code, and keeps SQLite at `/var/data/crewlocal.sqlite`. Startup creates the database if needed. Open the service's HTTPS link once Render reports it is live. Use that link directly. The app uses Render's assigned HTTPS origin automatically. Set `BETTER_AUTH_URL` explicitly only when switching to a different public domain.

Read `CREWLOCAL_PILOT_INVITE_CODE` in the Render service's **Environment** tab for invite-only signup. For the first operator, run the operator command from this runbook in the service's **Shell**, omitting `--env-file=/etc/crewlocal/pilot.env` because Render already provides the environment. A Render deployment starts with a fresh database unless you restore an existing backup into its disk.
