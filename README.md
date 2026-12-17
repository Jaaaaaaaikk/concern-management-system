# Nuxt Minimal Starter

Look at the [Nuxt documentation](https://nuxt.com/docs/getting-started/introduction) to learn more.

## Setup

Make sure to install dependencies:

```bash
# npm
npm install

# pnpm
pnpm install

# yarn
yarn install

# bun
bun install
```

### Existing database migration

Before running this version against an existing database, apply
[`database/migrations/20261005_add_user_profile_photo.sql`](./database/migrations/20261005_add_user_profile_photo.sql)
to add the nullable `users.profile_photo` column. Fresh databases created from
`concern_management.sql` already include this column.

Apply [`database/migrations/20261028_add_organization_concern_types.sql`](./database/migrations/20261028_add_organization_concern_types.sql)
to existing databases before deploying category-based organization routing.
The migration initially maps each active concern category to every active
Admin Facilities organization, preserving the existing routing behavior; a
Superadmin can then adjust each organization's supported categories.

Before enabling 30-minute late-concern reminders, apply
[`database/migrations/20261218_add_late_concern_email_tracking.sql`](./database/migrations/20261218_add_late_concern_email_tracking.sql)
to add the delivery tracking columns used by the scheduled checker.

Apply [`database/migrations/20261218_add_late_concern_email_tracking.sql`](./database/migrations/20261218_add_late_concern_email_tracking.sql)
before deploying the 30-minute late-response email checker.

## Development Server

Start the development server on `http://localhost:3000`:

```bash
# npm
npm run dev

# pnpm
pnpm dev

# yarn
yarn dev

# bun
bun run dev
```

## Production

Build the application for production:

```bash
# npm
npm run build

# pnpm
pnpm build

# yarn
yarn build

# bun
bun run build
```

### Private concern attachments

Concern images are stored outside Nuxt's public static directory in
`data/uploads/concerns` by default. Keep this directory with the deployed
application data and include it in backups. You can set `CONCERN_UPLOAD_DIR` in
the production environment to an absolute persistent directory outside the
application's `public` folder. On server startup, existing concern images in
`public/uploads/concerns` and `.output/public/uploads/concerns` are migrated to
that private directory. The concern API then serves them only to signed-in users
who are allowed to view that concern.

Do not delete the private upload directory when updating the app. Back it up
alongside the database. User profile photos are also stored privately in
`data/uploads/users` by default (`PROFILE_PHOTO_DIR` can override this location).
Existing profile photos are migrated from the public uploads directories on
startup and are served only to signed-in users.

### Windows database and concern-upload backups

Use [`scripts/backup/Backup-ConcernManagement.ps1`](./scripts/backup/Backup-ConcernManagement.ps1)
to create a timestamped full MariaDB database dump and a matching copy of concern
uploads. The script requires an external `BackupRoot` and a protected MariaDB
client options file; it never stores the database password in the script. See
[`docs/backup-restore.md`](./docs/backup-restore.md) for path configuration,
credential-file protection, a manual test, daily Windows Task Scheduler setup,
retention behavior, and safe restore verification steps. Set the upload path in
the scheduled task explicitly if this deployment uses `CONCERN_UPLOAD_DIR`.

### Login session retention

Expired or revoked login-session records are permanently deleted after six
months. The server runs this cleanup once at startup and then once per day; active
sessions are excluded. Apply
[`database/migrations/20261015_add_session_retention_index.sql`](./database/migrations/20261015_add_session_retention_index.sql)
to existing databases to support the cleanup query efficiently. Database backups
remain the recovery path for records deleted by retention.

### Concern email notifications

New concerns continue to create in-app notifications and also send an email to the
assigned team. Configure the SMTP settings and team inboxes from
[.env.example](./.env.example) in the server's private `.env` file or deployment
environment. SMTP uses STARTTLS on port 587; `SMTP_USER` and `SMTP_PASSWORD` must
be supplied privately, and `SMTP_FROM` must be an address the SMTP account may send
as. Set `APP_BASE_URL` to the deployed application URL to include a sign-in hyperlink.
The Outlook-friendly email includes concern details,
priority and status, and a clear automated/do-not-reply notice. Never commit `.env`
or put SMTP credentials in client-side code.

For testing, set `CONCERN_EMAIL_TEST_TO` to the tester's Outlook address. While it is
non-empty, new-concern messages go only to that address and executive CC is suppressed.
Clear it after testing to enable department routing.

Production routing matches the assigned organization name: Engineering Department →
`CONCERN_EMAIL_ENGINEERING`; Safety and Security (SSI) → `CONCERN_EMAIL_EHSS`; ICT
Department → `CONCERN_EMAIL_ICT`. Only the matching department inbox is placed in To.
`CONCERN_EMAIL_CC` optionally copies the configured Felcris Centrale executive on
production notifications for any of these departments. Multiple CC addresses can be
comma-separated. SMTP failures are logged and do not undo a saved concern.

The assigned organization has 30 minutes to make its first status update or comment.
If the first response comes after that deadline—or no response has been made—the
concern is marked late and a single reminder email is sent to its receiving-team inbox
with the configured executive CC. The late-response flag remains visible after work
begins, separately from the current workflow status. The checker runs every minute
and retries after temporary SMTP failures. Test override delivery never CCs executives.

Locally preview production build:

```bash
# npm
npm run preview

# pnpm
pnpm preview

# yarn
yarn preview

# bun
bun run preview
```

Check out the [deployment documentation](https://nuxt.com/docs/getting-started/deployment) for more information.
