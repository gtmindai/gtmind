# Roadmap

The order the backend gets built in. Each phase ships something usable on its own.

```mermaid
flowchart LR
  P0["0 · Foundation"] --> P1["1 · Google sign-in + GSC/GA4 sync"]
  P1 --> P2["2 · CRM sync"]
  P2 --> P3["3 · Join + score"]
  P3 --> P4["4 · Agents"]
  P4 --> P5["5 · Learn"]
```

## Phase 0 — Foundation ✅

- [x] Split the repo into `frontend/` and `backend/`
- [x] Express 5 app with Helmet, CORS allow-list, JSON logging, one error format
- [x] Zod-validated environment variables
- [x] PostgreSQL via Drizzle; first migration with accounts, connections and sync runs
- [x] `/health` and `/health/ready`
- [x] Deploy API + Postgres to Railway, point `api.gtmind.in` at it

## Phase 1 — Google sign-in + Search Console / GA4 sync

One "Continue with Google" flow signs the user in **and** grants read-only Search Console and GA4 access.

- [x] OAuth with PKCE + state, `openid email profile webmasters.readonly analytics.readonly`, offline access
- [x] User, organization and connection created in one transaction on first sign-in; session cookie; `GET /v1/me`; logout
- [x] Tokens encrypted with AES-256-GCM; automatic refresh; revoked tokens mark the connection as `error`
- [x] Discover every verified Search Console site and GA4 property as a **source**
- [x] pg-boss job queue inside the API process; one sync at a time per source; daily 05:00 UTC schedule
- [x] 16-month backfill, then daily re-fetch of the days Google is still revising
- [x] `gsc_page_daily`, `gsc_query_daily`, `ga4_landing_daily`, joined on normalized (host, path)
- [x] `GET /v1/reports/pages`: search and traffic side by side per page
- [x] Disconnect revokes at Google and deletes every synced row
- [ ] Create the Google Cloud project + OAuth client, set Railway variables, first real sync
- [ ] Start Google OAuth app verification (needed before anyone outside the test-user list can connect)
- [ ] Rate limiting on auth routes

**Done when:** signing in with the gtmind Google account fills the tables with 16 months of gtmind.in data, and they refresh daily.

## Later — Leads (optional)

- [ ] `leads` table + `POST /v1/webhooks/cal` with signature check, including the page each booking came from

## Phase 2 — CRM sync

- [ ] HubSpot OAuth (read-only CRM scopes)
- [ ] `crm_companies`, `crm_contacts` (with first page seen), `crm_deals`
- [ ] Salesforce after HubSpot, same module interface

**Done when:** closed-won deals are in the database with the page each one started on.

## Phase 3 — Join and score

- [ ] Views joining queries → pages → deals by normalized URL
- [ ] First play types: decaying page, content gap, competitor comparison page
- [ ] Rules-based scoring (value, confidence, effort) from the org's own win rate and deal size
- [ ] `GET /v1/plays` for the dashboard
- [ ] Start the dashboard app at `app.gtmind.in`

**Done when:** a connected customer sees a ranked list of plays with a dollar figure on each.

## Phase 4 — Agents

- [ ] Approve / dismiss plays
- [ ] First agent: page refresh brief → draft, published only after approval
- [ ] Every write logged in `agent_changes`; one-click revert
- [ ] Write scopes requested per agent, only when switched on

## Phase 5 — Learn

- [ ] `outcome:check` jobs at 3 and 6 weeks
- [ ] Score accuracy per org, shown honestly in the dashboard
- [ ] Feed outcomes back into scoring
