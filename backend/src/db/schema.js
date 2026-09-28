import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const day = (name) => date(name, { mode: "string" });

export const memberRole = pgEnum("member_role", ["owner", "admin", "member"]);
export const provider = pgEnum("provider", ["google", "hubspot", "salesforce"]);
export const connectionStatus = pgEnum("connection_status", ["active", "error", "revoked"]);
export const syncStatus = pgEnum("sync_status", ["queued", "running", "succeeded", "failed"]);
export const googleSourceKind = pgEnum("google_source_kind", ["gsc_site", "ga4_property"]);

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  createdAt: createdAt(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name"),
  avatarUrl: text("avatar_url"),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("member"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.userId] })],
);

// Stores a hash of the session token, never the token itself.
export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

// OAuth tokens are encrypted before they reach this table.
export const connections = pgTable(
  "connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    provider: provider("provider").notNull(),
    externalAccountId: text("external_account_id").notNull(),
    scopes: text("scopes").array().notNull().default([]),
    accessTokenEnc: text("access_token_enc"),
    refreshTokenEnc: text("refresh_token_enc"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    status: connectionStatus("status").notNull().default("active"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.organizationId, t.provider, t.externalAccountId)],
);

// One Search Console site or GA4 property reachable through a Google connection.
export const googleSources = pgTable(
  "google_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    kind: googleSourceKind("kind").notNull(),
    externalId: text("external_id").notNull(),
    name: text("name").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    syncedThrough: day("synced_through"),
    backfilledAt: timestamp("backfilled_at", { withTimezone: true }),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.connectionId, t.kind, t.externalId)],
);

export const syncRuns = pgTable("sync_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  connectionId: uuid("connection_id")
    .notNull()
    .references(() => connections.id, { onDelete: "cascade" }),
  sourceId: uuid("source_id").references(() => googleSources.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  status: syncStatus("status").notNull().default("queued"),
  rangeStart: day("range_start"),
  rangeEnd: day("range_end"),
  rowsWritten: integer("rows_written").notNull().default(0),
  error: text("error"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  createdAt: createdAt(),
});

const sourceRef = () =>
  uuid("source_id")
    .notNull()
    .references(() => googleSources.id, { onDelete: "cascade" });

const orgRef = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

// Search Console totals per page per day. Complete: includes anonymized queries.
export const gscPageDaily = pgTable(
  "gsc_page_daily",
  {
    organizationId: orgRef(),
    sourceId: sourceRef(),
    date: day("date").notNull(),
    host: text("host").notNull(),
    path: text("path").notNull(),
    clicks: integer("clicks").notNull(),
    impressions: integer("impressions").notNull(),
    position: doublePrecision("position").notNull(),
  },
  (t) => [
    primaryKey({ name: "gsc_page_daily_pk", columns: [t.sourceId, t.date, t.host, t.path] }),
    index("gsc_page_daily_org_page_idx").on(t.organizationId, t.host, t.path, t.date),
  ],
);

// Search Console per query per page per day. Excludes anonymized queries by design.
export const gscQueryDaily = pgTable(
  "gsc_query_daily",
  {
    organizationId: orgRef(),
    sourceId: sourceRef(),
    date: day("date").notNull(),
    host: text("host").notNull(),
    path: text("path").notNull(),
    query: text("query").notNull(),
    clicks: integer("clicks").notNull(),
    impressions: integer("impressions").notNull(),
    position: doublePrecision("position").notNull(),
  },
  (t) => [
    primaryKey({ name: "gsc_query_daily_pk", columns: [t.sourceId, t.date, t.host, t.path, t.query] }),
    index("gsc_query_daily_org_date_idx").on(t.organizationId, t.date),
  ],
);

// GA4 sessions per landing page, channel, source and medium per day.
export const ga4LandingDaily = pgTable(
  "ga4_landing_daily",
  {
    organizationId: orgRef(),
    sourceId: sourceRef(),
    date: day("date").notNull(),
    host: text("host").notNull(),
    path: text("path").notNull(),
    channelGroup: text("channel_group").notNull(),
    trafficSource: text("traffic_source").notNull(),
    medium: text("medium").notNull(),
    sessions: integer("sessions").notNull(),
    engagedSessions: integer("engaged_sessions").notNull(),
    totalUsers: integer("total_users").notNull(),
    newUsers: integer("new_users").notNull(),
    keyEvents: doublePrecision("key_events").notNull(),
  },
  (t) => [
    primaryKey({ name: "ga4_landing_daily_pk", columns: [t.sourceId, t.date, t.host, t.path, t.channelGroup, t.trafficSource, t.medium] }),
    index("ga4_landing_daily_org_page_idx").on(t.organizationId, t.host, t.path, t.date),
  ],
);
