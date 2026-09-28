# Data model

All tables live in one PostgreSQL database. The schema is defined in [`backend/src/db/schema.js`](../backend/src/db/schema.js) and migrations are generated into `backend/drizzle/`.

**Status:** tables marked **built** exist today (migrations `0000_init`, `0001_google_sync`). Tables marked **planned** get added in the roadmap phase shown.

## Relationships

```mermaid
erDiagram
  organizations ||--o{ memberships : has
  users ||--o{ memberships : has
  users ||--o{ sessions : has
  organizations ||--o{ connections : owns
  connections ||--o{ google_sources : reaches
  google_sources ||--o{ sync_runs : logs

  google_sources ||--o{ gsc_page_daily : fills
  google_sources ||--o{ gsc_query_daily : fills
  google_sources ||--o{ ga4_landing_daily : fills
  connections ||--o{ crm_contacts : fills
  connections ||--o{ crm_deals : fills
  crm_contacts ||--o{ crm_deals : "linked to"
  organizations ||--o{ pages : owns

  organizations ||--o{ plays : owns
  plays ||--o{ agent_runs : "executed by"
  agent_runs ||--o{ agent_changes : writes
  plays ||--o{ outcomes : "measured by"
```

Every table except `users` and `sessions` carries `organization_id`, so one customer can never read another's data.

## Accounts — built

| Table | Key columns | Notes |
|---|---|---|
| `organizations` | `id`, `name`, `slug` (unique) | One per customer company |
| `users` | `id`, `email` (unique), `name`, `avatar_url` | A person; can belong to several orgs |
| `memberships` | `organization_id` + `user_id` (PK), `role` | `owner` / `admin` / `member` |
| `sessions` | `id` (SHA-256 of the cookie token), `user_id`, `expires_at` | Logout = delete the row |

## Connections — built

| Table | Key columns | Notes |
|---|---|---|
| `connections` | `organization_id`, `provider`, `external_account_id`, `scopes[]`, `access_token_enc`, `refresh_token_enc`, `status`, `last_synced_at` | Unique on (org, provider, account). Tokens are encrypted before insert |
| `sync_runs` | `connection_id`, `kind`, `status`, `rows_written`, `error`, `started_at`, `finished_at` | One row per sync attempt; powers the "last synced" UI and debugging |

## Google sources — built

| Table | Key columns | Notes |
|---|---|---|
| `google_sources` | `connection_id`, `kind` (`gsc_site` / `ga4_property`), `external_id`, `name`, `enabled`, `synced_through`, `backfilled_at`, `last_sync_at`, `last_error` | One Search Console site or GA4 property. Unique on (connection, kind, external id). `synced_through` is the resume point |
| `sync_runs` | `source_id`, `range_start`, `range_end`, `status`, `rows_written`, `error` | One row per sync attempt |

## Search and traffic data — built

Stored at the grain Google provides, one row per day. Every row carries `organization_id` and `source_id`; deleting a source deletes its rows.

| Table | Primary key | Metrics |
|---|---|---|
| `gsc_page_daily` | source, date, host, path | clicks, impressions, position |
| `gsc_query_daily` | source, date, host, path, query | clicks, impressions, position |
| `ga4_landing_daily` | source, date, host, path, channel_group, traffic_source, medium | sessions, engaged_sessions, total_users, new_users, key_events |

- **CTR is never stored**; it's `clicks / impressions`, computed when read.
- **Position is an impression-weighted average.** Averaging over days or pages must weight by impressions: `sum(position * impressions) / sum(impressions)`.
- **`gsc_page_daily` totals are complete; `gsc_query_daily` is not**, because Google withholds anonymized queries from query-level data.
- **`total_users` is not additive** across days or pages (the same person can appear in several rows). Sessions and key events are.
- `path` is capped at 1,024 characters and `query` at 512, to keep primary keys inside Postgres index limits.

### The join key

Search Console reports full URLs, GA4 reports a host name plus landing page. Both become the same `(host, path)`:

| Raw value | Stored host | Stored path |
|---|---|---|
| `https://www.gtmind.in/blog/seo-roi/?utm_source=x` | `gtmind.in` | `/blog/seo-roi` |
| GA4 `www.gtmind.in` + `/blog/seo-roi` | `gtmind.in` | `/blog/seo-roi` |

Rules: lowercase host, drop `www.` and default ports, drop query string and fragment, decode percent-encoding, collapse `//`, remove the trailing slash (except `/`). See [`backend/src/lib/url.js`](../backend/src/lib/url.js).

## CRM data — planned (phase 2)

| Table | Grain / primary key | Main columns |
|---|---|---|
| `crm_companies` | org, provider, external_id | name, domain |
| `crm_contacts` | org, provider, external_id | email, company_id, first_page_host, first_page_path, created_at_source |
| `crm_deals` | org, provider, external_id | contact_id, amount, currency, stage, is_won, closed_at |

A contact's first page is normalized with the same rules, so revenue joins straight onto `(host, path)`.

## Plays and agents — planned (phases 3–5)

| Table | Key columns | Notes |
|---|---|---|
| `plays` | `kind`, `title`, `value_monthly`, `confidence`, `effort`, `status`, `evidence` (jsonb) | `status`: proposed → approved → running → done / dismissed |
| `agent_runs` | `play_id`, `agent`, `status`, `started_at`, `finished_at` | One execution of an approved play |
| `agent_changes` | `agent_run_id`, `target`, `before` (jsonb), `after` (jsonb), `reverted_at` | Every external write, so it can be rolled back |
| `outcomes` | `play_id`, `metric`, `baseline`, `current`, `measured_at` | Filled 3–6 weeks after a play ships; feeds scoring accuracy |

## Leads — planned (optional)

| Table | Key columns | Notes |
|---|---|---|
| `leads` | `email`, `name`, `company`, `source`, `booked_for`, `payload` (jsonb) | Written by the Cal.com webhook |

## Conventions

- Primary keys: `uuid` with `defaultRandom()`, except natural-key fact tables.
- Timestamps: `timestamptz`, named `*_at`, `created_at` on every table.
- Money: `numeric(14,2)` plus a `currency` column. Never floats.
- Enums: Postgres enums for small fixed sets (`provider`, `status`); plain `text` when the set will grow.
- Deletes: `on delete cascade` from `organizations` and `connections`, so disconnecting a source removes its data.
