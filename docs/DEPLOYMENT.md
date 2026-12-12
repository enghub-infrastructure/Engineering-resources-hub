# Production deployment

The web app can deploy to Vercel as a static React site. The API remains a separate long-running Node service and uses PostgreSQL for accounts, sessions, academic records, resource metadata, and governance; file bytes can be stored in a private Cloudflare R2 bucket. Select an API host that supports Node.js 24 or newer, persistent PostgreSQL connections, TLS, and environment secrets.

## Production topology

- Publish the web build from `apps/web/dist` on Vercel. Configure the Vercel project's Root Directory as `apps/web`; `apps/web/vercel.json` uses that directory's `npm run build` script, publishes `dist`, and rewrites React Router paths to the SPA entry point so refreshes and direct links work.
- Run the API as a persistent Node service from the monorepo root with `npm run start:api`.
- Set Vercel's `VITE_API_ORIGIN` build environment variable to the API's HTTPS origin (for example `https://api.example.com`). The frontend sends `/api/v1` requests directly to that origin, including credentials; Vite's proxy only serves local development.
- Assign the Vercel project a custom website domain and keep the API hostname under the same registrable domain, such as `enghub.example.com` and `api.example.com`. The session cookies use `SameSite=Lax`; unrelated site domains can prevent browser cookies from accompanying API requests.
- Configure `WEB_ORIGIN` to the exact website origin, including `https://` and no path. The API enables credentialed CORS for this origin.

## Build and start

Use Node.js 24 or newer and install from the lockfile. The Prisma client is generated into an ignored directory, so generate it as part of each clean deployment build:

```sh
npm ci
npm run build:production
```

Configure the Vercel project with `apps/web` as its Root Directory, `npm run build` as its Build Command, and `dist` as its Output Directory. Set `VITE_API_ORIGIN` in Vercel for Production and Preview environments as appropriate; Vite embeds this value at build time. Configure the API service start command as:

```sh
npm run start:api
```

The API process listens on `API_PORT` (or the port supplied by the host). Configure health checks to use `/health/live` for process liveness and `/health/ready` to check API and database readiness.

## Database release steps

Provide `DATABASE_URL` to the build/release environment. Back up production data before a schema release, then apply checked-in migrations with:

```sh
npm run db:deploy
```

This uses Prisma's production `migrate deploy` command. `npm run db:migrate` is the development workflow and must not be used for production releases. Generate the Super Admin once with the documented `npm run auth:bootstrap-admin` command and process-only `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, and `BOOTSTRAP_ADMIN_PASSWORD` values. Never add those values to `.env.example` or source control.

Seed only after verifying the course catalogue and import file intended for production. The current seed includes Computer Engineering course offerings and creates the Electrical and Electronics Engineering department without course offerings.

## Required API configuration

Set these in the hosting provider's secret/configuration store, not in a committed file:

- `NODE_ENV=production`
- `API_PORT` (if required by the host)
- `WEB_ORIGIN=https://<website-hostname>`
- `DATABASE_URL=<managed-postgresql-connection-string>`
- Either `BREVO_API_KEY=<Brevo-API-key>` (HTTPS API; works on Render Free) or `EMAIL_SMTP_URL=<smtp-or-smtps-connection-url>` (SMTP; requires a host that permits the provider's SMTP port)
- `EMAIL_FROM=<verified-sender-address>`

For Render Free, use `BREVO_API_KEY`; this API sends over HTTPS on port 443. The key is available in Brevo under **Settings → SMTP & API → API Keys**. Configure `EMAIL_FROM` as a sender approved in Brevo. For better inbox delivery, use an address on a domain you own and authenticate that domain in Brevo. When both providers are configured during migration, Brevo takes priority. Remove the old `EMAIL_SMTP_URL` after confirming the API key works. SMTP remains available for hosting plans that permit the provider's SMTP port; do not change an SMTP URL to port 443.
- `RESOURCE_STORAGE_PROVIDER=r2`
- `R2_ENDPOINT`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY`
- `RESOURCE_MAX_FILE_SIZE_BYTES` and `RESOURCE_PURGE_INTERVAL_MS` if changing their defaults

Use a private R2 bucket and a token limited to that bucket. Keep its credentials server-side. Uploads and reads currently stream through the API; configure the proxy to permit at least the configured maximum upload size and allow a suitable request timeout. See [STORAGE.md](STORAGE.md) for R2 setup and migration details.

## Before accepting uploads

The API checks extension, declared media type, size, and file signatures, but it does not scan for malware. Add scanning before public uploads, or implement an upload-off switch and launch in read-only mode until scanning is available. Failed-upload cleanup and alerts for missing objects are also outstanding.

The API currently keeps authentication rate limits in memory and runs the scheduled Trash purge worker in its server process. Start with one API instance. Before adding replicas, configure a shared rate-limit store and move the purge worker to a single scheduled worker or otherwise ensure only one instance runs it.

## Launch verification

1. Confirm the site and API resolve over HTTPS, and `/api/*` reaches the API.
2. Confirm `/health/live` and `/health/ready` succeed from the host's health checker.
3. Register an account and verify that the email arrives and links back to the production website.
4. Sign in, refresh, and sign out; confirm session cookies are `Secure` and authenticated requests work through the proxy.
5. Upload a test PDF, approve it, verify guest access to the approved file, and verify guest denial for pending, rejected, trashed, and quarantined files.
6. Exercise a deletion request, restore, and purge in the approved test process.
7. Confirm database backups, R2 retention, monitoring alerts, and a tested restore procedure.

See [STORAGE.md](STORAGE.md) for storage migration and recovery considerations.
