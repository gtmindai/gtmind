import { and, eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import { connections, googleSources, syncRuns } from "../../db/schema.js";
import { addDays, dateWindows, daysAgo, maxDate } from "../../lib/dates.js";
import { logger } from "../../lib/logger.js";
import { getAccessToken } from "../google/tokens.js";
import { analyticsPlan } from "./analytics.js";
import { searchConsolePlan } from "./searchConsole.js";

const PLANS = { gsc_site: searchConsolePlan, ga4_property: analyticsPlan };

// First run backfills the full history; later runs re-fetch the last few
// days (still being revised by Google) and continue to yesterday.
export function syncRange(source, plan = PLANS[source.kind]) {
  const earliest = daysAgo(plan.backfillDays);
  const end = daysAgo(plan.lagDays);
  const start = source.syncedThrough ? maxDate(addDays(source.syncedThrough, -plan.refetchDays), earliest) : earliest;
  return { start, end };
}

export async function runSourceSync(sourceId) {
  const [source] = await db.select().from(googleSources).where(eq(googleSources.id, sourceId));
  if (!source?.enabled) return { skipped: true };

  const [connection] = await db.select().from(connections).where(eq(connections.id, source.connectionId));
  const plan = PLANS[source.kind];
  const { start, end } = syncRange(source, plan);

  const [run] = await db
    .insert(syncRuns)
    .values({
      connectionId: connection.id,
      sourceId: source.id,
      kind: source.kind,
      status: "running",
      rangeStart: start,
      rangeEnd: end,
      startedAt: new Date(),
    })
    .returning();

  let rowsWritten = 0;
  let syncedThrough = source.syncedThrough;

  try {
    for (const [from, to] of dateWindows(start, end, plan.windowDays)) {
      const token = await getAccessToken(connection);
      rowsWritten += await plan.syncWindow({ token, source, from, to });
      syncedThrough = syncedThrough ? maxDate(syncedThrough, to) : to;
      await db.update(googleSources).set({ syncedThrough }).where(eq(googleSources.id, source.id));
    }

    const now = new Date();
    await db.update(syncRuns).set({ status: "succeeded", rowsWritten, finishedAt: now }).where(eq(syncRuns.id, run.id));
    await db
      .update(googleSources)
      .set({ lastSyncAt: now, lastError: null, backfilledAt: source.backfilledAt ?? now })
      .where(eq(googleSources.id, source.id));
    await db.update(connections).set({ lastSyncedAt: now }).where(eq(connections.id, connection.id));

    logger.info({ sourceId, kind: source.kind, start, end, rowsWritten }, "sync finished");
    return { rowsWritten, start, end };
  } catch (err) {
    await db
      .update(syncRuns)
      .set({ status: "failed", rowsWritten, error: err.message, finishedAt: new Date() })
      .where(eq(syncRuns.id, run.id));
    await db.update(googleSources).set({ lastError: err.message }).where(eq(googleSources.id, source.id));
    throw err;
  }
}

export async function listSyncableSourceIds() {
  const rows = await db
    .select({ id: googleSources.id })
    .from(googleSources)
    .innerJoin(connections, eq(connections.id, googleSources.connectionId))
    .where(and(eq(googleSources.enabled, true), eq(connections.status, "active")));
  return rows.map((row) => row.id);
}
