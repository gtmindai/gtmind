import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./db/client.js";
import { startJobs, stopJobs } from "./jobs/queue.js";
import { logger } from "./lib/logger.js";

await startJobs();

const server = createApp().listen(env.PORT, () => {
  logger.info(`API listening on http://localhost:${env.PORT}`);
});

function shutdown(signal) {
  logger.info({ signal }, "shutting down");
  server.close(async () => {
    await stopJobs();
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
