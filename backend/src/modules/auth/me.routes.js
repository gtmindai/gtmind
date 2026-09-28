import { desc, eq, sql } from "drizzle-orm";
import { Router } from "express";
import { db } from "../../db/client.js";
import { connections, googleSources, organizations, syncRuns } from "../../db/schema.js";
import { SCOPES } from "../google/client.js";

export const meRouter = Router();

meRouter.get("/", async (req, res) => {
  const orgId = req.orgId;

  const [organization] = await db.select().from(organizations).where(eq(organizations.id, orgId));

  const connectionRows = await db
    .select({
      id: connections.id,
      provider: connections.provider,
      status: connections.status,
      scopes: connections.scopes,
      lastSyncedAt: connections.lastSyncedAt,
      createdAt: connections.createdAt,
    })
    .from(connections)
    .where(eq(connections.organizationId, orgId));

  const sources = await db
    .select({
      id: googleSources.id,
      kind: googleSources.kind,
      name: googleSources.name,
      externalId: googleSources.externalId,
      enabled: googleSources.enabled,
      syncedThrough: googleSources.syncedThrough,
      lastSyncAt: googleSources.lastSyncAt,
      lastError: googleSources.lastError,
    })
    .from(googleSources)
    .where(eq(googleSources.organizationId, orgId))
    .orderBy(googleSources.kind, googleSources.name);

  const recentRuns = await db
    .select({
      sourceId: syncRuns.sourceId,
      kind: syncRuns.kind,
      status: syncRuns.status,
      rangeStart: syncRuns.rangeStart,
      rangeEnd: syncRuns.rangeEnd,
      rowsWritten: syncRuns.rowsWritten,
      error: syncRuns.error,
      startedAt: syncRuns.startedAt,
      finishedAt: syncRuns.finishedAt,
    })
    .from(syncRuns)
    .innerJoin(connections, eq(connections.id, syncRuns.connectionId))
    .where(eq(connections.organizationId, orgId))
    .orderBy(desc(syncRuns.createdAt))
    .limit(10);

  const { rows: [stored] } = await db.execute(sql`
    select
      (select count(*) from gsc_page_daily where organization_id = ${orgId})::int as gsc_page_rows,
      (select count(*) from gsc_query_daily where organization_id = ${orgId})::int as gsc_query_rows,
      (select count(*) from ga4_landing_daily where organization_id = ${orgId})::int as ga4_rows
  `);

  res.json({
    user: { id: req.user.id, email: req.user.email, name: req.user.name },
    organization: { id: organization.id, name: organization.name },
    connections: connectionRows.map((c) => ({
      ...c,
      missingScopes: Object.entries(SCOPES)
        .filter(([, scope]) => !c.scopes.includes(scope))
        .map(([name]) => name),
    })),
    sources,
    recentRuns,
    stored,
  });
});
