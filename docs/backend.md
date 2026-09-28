# Backend

Express 5 + PostgreSQL, in [`backend/`](../backend). For the reasoning behind the stack, see [system-design.md](system-design.md).

## Run it locally

```bash
cd backend
cp .env.example .env        # fill in the Google + encryption values
docker compose up -d        # local Postgres on :5432 (or point DATABASE_URL at Neon/Railway)
npm install
npm run db:migrate          # create the tables
npm run dev                 # http://localhost:4000, restarts on file changes
```

Check it: `curl localhost:4000/health` → `{"status":"ok"}`, and `curl localhost:4000/health/ready` → `{"status":"ok","database":"up"}`.

## Folder structure

```text
backend/
├── drizzle/                     generated SQL migrations (commit these)
├── drizzle.config.js            migration tool config
├── docker-compose.yml           local Postgres
└── src/
    ├── server.js                starts the job queue, then HTTP; graceful shutdown
    ├── app.js                   middleware → routes → errors
    ├── config/env.js            reads + validates env vars with Zod; exits if invalid
    ├── db/
    │   ├── client.js            pg pool + Drizzle instance
    │   ├── migrate.js           applies drizzle/ migrations (no dev tools needed)
    │   └── schema.js            every table, in one place
    ├── jobs/queue.js            pg-boss queues, workers and the daily schedule
    ├── lib/
    │   ├── crypto.js            AES-256-GCM for tokens, SHA-256, random tokens
    │   ├── url.js               normalizes URLs to the (host, path) join key
    │   ├── dates.js             ISO date helpers, date windows
    │   ├── logger.js            pino (JSON logs)
    │   └── errors.js            HttpError(status, message, code)
    ├── middleware/              notFound, errorHandler
    └── modules/
        ├── health/              GET /health, GET /health/ready
        ├── auth/                Google sign-in, sessions, GET /v1/me
        ├── google/              Google API client, token refresh, source discovery, source routes
        ├── sync/                Search Console + GA4 sync, window replace, sync orchestration
        └── reports/             GET /v1/reports/pages
```

Routes parse input and send JSON; services hold the logic and database access. The same sync services run from HTTP requests and from queued jobs.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Start with `--watch`, loading `.env` |
| `npm start` | Production start (env comes from the host) |
| `npm run db:generate` | After editing `schema.js`: write a new SQL migration into `drizzle/` |
| `npm run db:migrate` | Apply pending migrations to `DATABASE_URL` (runs `src/db/migrate.js`; also Railway's pre-deploy step) |
| `npm run db:studio` | Browse the database in a local web UI |

Changing the schema is always: edit `schema.js` → `db:generate` → review the SQL → commit → `db:migrate`.

## API conventions

| Rule | Detail |
|---|---|
| Base URL | `https://api.gtmind.in` (local: `http://localhost:4000`) |
| Versioning | Product routes under `/v1/...`; `/health` stays unversioned for the host's health checks |
| Format | JSON in, JSON out |
| Validation | Every body, query and param parsed with a Zod schema; failures return 400 automatically |
| Auth | Session cookie `gtm_session` (30 days); `requireAuth` loads `req.user` and `req.orgId` |
| Errors | Always `{ "error": { "code": "not_found", "message": "..." } }`. 5xx responses never leak internals |
| IDs | UUIDs in URLs |

### Endpoints

| Method + path | Auth | Purpose |
|---|---|---|
| `GET /health`, `GET /health/ready` | — | Liveness; readiness including the database |
| `GET /v1/auth/google/start` | — | Redirects to Google (sign-in + read-only Search Console and GA4) |
| `GET /v1/auth/google/callback` | — | Creates user, organization, connection and session; discovers sources; queues syncs |
| `POST /v1/auth/logout` | session | Ends the session |
| `GET /v1/me` | session | User, organization, connections (with missing scopes), sources, last 10 sync runs, stored row counts |
| `POST /v1/connections/:id/discover` | session | Look for new Search Console sites / GA4 properties and sync them |
| `DELETE /v1/connections/:id` | session | Revoke at Google and delete the connection, its sources and all synced rows |
| `PATCH /v1/sources/:id` | session | `{ "enabled": false }` to stop syncing a site or property |
| `POST /v1/sources/:id/sync` | session | Queue a sync now (202) |
| `GET /v1/reports/pages?days=28&limit=50` | session | Per page: clicks, impressions, CTR, position, sessions, organic sessions, engaged sessions, key events |

Planned: `GET /v1/plays` (phase 3), `POST /v1/plays/:id/approve` and `/dismiss` (phase 4), `POST /v1/agent-changes/:id/revert` (phase 4), `POST /v1/webhooks/cal` (optional).

## How syncing works

| | Search Console | GA4 |
|---|---|---|
| First sync | 486 days back (16 months) | 486 days back, to line up with Search Console |
| Ends at | 2 days ago (final data only) | Yesterday |
| Later syncs | Re-fetch the last 4 days, then continue | Re-fetch the last 3 days, then continue |
| Window size | 7 days per request batch | 30 days per request batch |
| Tables | `gsc_page_daily`, `gsc_query_daily` | `ga4_landing_daily` |

- **Each window is replaced atomically**: delete that source's rows for the window, insert the fresh ones, in one transaction. Re-running a sync never duplicates or leaves stale rows.
- **Progress is saved per window** in `google_sources.synced_through`, so an interrupted backfill resumes where it stopped.
- **Rows that normalize to the same page are merged** before insert (`www.` vs apex, trailing slash, query strings). Search Console position is re-weighted by impressions when merging.
- **Page totals and query rows are stored separately.** Google hides rare ("anonymized") queries from query-level data, so page totals from `gsc_page_daily` are complete while `gsc_query_daily` is not. Use page totals for traffic numbers and query rows for "which searches".
- **Dates follow the provider**: Search Console reports in Pacific time, GA4 in the property's time zone.

## Background jobs

[pg-boss](https://github.com/timgit/pg-boss) keeps its queue in the same Postgres database (schema `pgboss`). For now the workers run **inside the API process**; set `RUN_JOBS=false` on an instance to turn them off there, e.g. when a separate worker service is added.

| Queue | Trigger | Does |
|---|---|---|
| `google-sync-source` | Sign-in, `POST /v1/sources/:id/sync`, enabling a source, the daily run | Syncs one source; `stately` policy allows one queued + one running per source; 3 retries with backoff |
| `google-sync-all` | Every day at 05:00 UTC | Queues a sync for every enabled source on an active connection |

Planned: `score:plays` after syncs (phase 3), `agent:run` on approval (phase 4), `outcome:check` 3 and 6 weeks after a play ships (phase 5).

## Environment variables

| Name | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | yes | OAuth client from Google Cloud |
| `TOKEN_ENCRYPTION_KEY` | yes | 32 random bytes, base64. Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Never change it once tokens are stored |
| `API_URL` | production | Public API URL, used for the OAuth redirect, e.g. `https://api.gtmind.in` |
| `NODE_ENV` | production | `production` makes cookies `Secure` |
| `CORS_ORIGINS` | no | Comma-separated allowed browser origins |
| `COOKIE_DOMAIN` | no | `.gtmind.in` to share the session with `app.gtmind.in` later |
| `APP_URL` | no | Where to land after sign-in (default `API_URL/v1/me`) |
| `RUN_JOBS` | no | `false` disables background workers on this instance |
| `LOG_LEVEL` | no | `info` by default |
| `PORT` | no | Set by the host |

New variables must be added to `src/config/env.js` **and** `.env.example` together, so the app refuses to start with a missing value instead of failing later.

## Google Cloud setup

1. **Create a project** at console.cloud.google.com.
2. **Enable three APIs** (APIs & Services → Library): *Google Search Console API*, *Google Analytics Data API*, *Google Analytics Admin API*.
3. **OAuth consent screen**: External; app name gtmind; support email; homepage `https://www.gtmind.in`; privacy policy `https://www.gtmind.in/privacy`; add scopes `.../auth/webmasters.readonly` and `.../auth/analytics.readonly`; add your own Google account under **Test users**.
4. **Credentials → Create credentials → OAuth client ID → Web application**. Authorized redirect URIs:
   - `https://api.gtmind.in/v1/auth/google/callback`
   - `http://localhost:4000/v1/auth/google/callback`
5. Copy the client ID and secret into the env vars above.

While the consent screen is in **Testing**, only listed test users can sign in, and Google expires their refresh tokens after **7 days** (sign in again to continue syncing). Publishing the app and passing Google's verification removes both limits.

## Deploying on Railway

Set once in the service's **Settings**, then click **Deploy** in the "Apply changes" bar. Unapplied changes are discarded.

| Setting | Value |
|---|---|
| Source → Root Directory | `backend` |
| Deploy → Pre-deploy Command | `npm run db:migrate` |
| Deploy → Custom Start Command | `npm start` |
| Deploy → Healthcheck Path | `/health` |
| Build → Watch Paths | `/backend/**` |

Variables (**Variables** tab): `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `NODE_ENV=production`, `API_URL=https://api.gtmind.in`, `CORS_ORIGINS=https://www.gtmind.in`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY`. `PORT` is set by Railway.

Railway's config-as-code file (`railway.json`) is deprecated and can't be enabled on new services, so these settings live in the dashboard.
