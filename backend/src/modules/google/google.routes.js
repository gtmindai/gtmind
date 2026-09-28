import { and, eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db/client.js";
import { connections, googleSources } from "../../db/schema.js";
import { decrypt } from "../../lib/crypto.js";
import { HttpError } from "../../lib/errors.js";
import { enqueueSourceSync } from "../../jobs/queue.js";
import { revokeToken } from "./client.js";
import { discoverSources } from "./sources.service.js";

export const googleRouter = Router();

const idParam = z.object({ id: z.uuid() });

async function findOwned(table, id, orgId) {
  const [row] = await db
    .select()
    .from(table)
    .where(and(eq(table.id, id), eq(table.organizationId, orgId)));
  if (!row) throw new HttpError(404, "Not found", "not_found");
  return row;
}

googleRouter.post("/connections/:id/discover", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const connection = await findOwned(connections, id, req.orgId);
  const { sources, errors } = await discoverSources(connection);
  await Promise.all(sources.filter((s) => s.enabled).map((s) => enqueueSourceSync(s.id)));
  res.json({ sources: sources.length, errors });
});

// Disconnecting revokes Google access and deletes every row synced through it.
googleRouter.delete("/connections/:id", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const connection = await findOwned(connections, id, req.orgId);
  const token = connection.refreshTokenEnc ?? connection.accessTokenEnc;
  if (token) await revokeToken(decrypt(token)).catch(() => {});
  await db.delete(connections).where(eq(connections.id, connection.id));
  res.status(204).end();
});

googleRouter.patch("/sources/:id", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
  await findOwned(googleSources, id, req.orgId);
  const [source] = await db.update(googleSources).set({ enabled }).where(eq(googleSources.id, id)).returning();
  if (enabled) await enqueueSourceSync(id);
  res.json(source);
});

googleRouter.post("/sources/:id/sync", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const source = await findOwned(googleSources, id, req.orgId);
  if (!source.enabled) throw new HttpError(409, "Enable this source before syncing it", "source_disabled");
  const jobId = await enqueueSourceSync(id);
  res.status(202).json({ queued: Boolean(jobId) });
});
