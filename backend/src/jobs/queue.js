import { PgBoss } from "pg-boss";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { listSyncableSourceIds, runSourceSync } from "../modules/sync/sync.service.js";

const QUEUES = {
  syncSource: "google-sync-source",
  syncAll: "google-sync-all",
};

const boss = new PgBoss({ connectionString: env.DATABASE_URL });
boss.on("error", (err) => logger.error({ err }, "job queue error"));

export async function startJobs() {
  await boss.start();

  // stately: at most one queued and one running sync per source.
  await boss.createQueue(QUEUES.syncSource, {
    policy: "stately",
    retryLimit: 3,
    retryDelay: 120,
    retryBackoff: true,
    expireInSeconds: 60 * 60,
  });
  await boss.createQueue(QUEUES.syncAll, { policy: "singleton" });

  if (!env.RUN_JOBS) return;

  await boss.work(QUEUES.syncSource, { localConcurrency: 2 }, async ([job]) => runSourceSync(job.data.sourceId));
  await boss.work(QUEUES.syncAll, async () => {
    const ids = await listSyncableSourceIds();
    await Promise.all(ids.map(enqueueSourceSync));
    return { queued: ids.length };
  });
  await boss.schedule(QUEUES.syncAll, "0 5 * * *", null, { tz: "UTC" });
}

export const enqueueSourceSync = (sourceId) => boss.send(QUEUES.syncSource, { sourceId }, { singletonKey: sourceId });

export const stopJobs = () => boss.stop({ graceful: true });
