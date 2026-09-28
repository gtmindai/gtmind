import { sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { googleSources } from "../../db/schema.js";
import { logger } from "../../lib/logger.js";
import { listAnalyticsProperties, listSearchConsoleSites, SCOPES } from "./client.js";
import { getAccessToken } from "./tokens.js";

// Finds every Search Console site and GA4 property the connection can read,
// and records them as sources. Existing sources keep their sync progress.
export async function discoverSources(connection) {
  const token = await getAccessToken(connection);
  const found = [];
  const errors = [];

  if (connection.scopes.includes(SCOPES.searchConsole)) {
    try {
      const sites = await listSearchConsoleSites(token);
      found.push(...sites.map((site) => ({ kind: "gsc_site", externalId: site.siteUrl, name: site.siteUrl })));
    } catch (err) {
      errors.push(`Search Console: ${err.message}`);
    }
  }

  if (connection.scopes.includes(SCOPES.analytics)) {
    try {
      const properties = await listAnalyticsProperties(token);
      found.push(...properties.map((p) => ({ kind: "ga4_property", externalId: p.id, name: p.name })));
    } catch (err) {
      errors.push(`Google Analytics: ${err.message}`);
    }
  }

  if (errors.length) logger.warn({ connectionId: connection.id, errors }, "source discovery incomplete");
  if (!found.length) return { sources: [], errors };

  const sources = await db
    .insert(googleSources)
    .values(found.map((source) => ({ ...source, organizationId: connection.organizationId, connectionId: connection.id })))
    .onConflictDoUpdate({
      target: [googleSources.connectionId, googleSources.kind, googleSources.externalId],
      set: { name: sql`excluded.name` },
    })
    .returning();

  return { sources, errors };
}
