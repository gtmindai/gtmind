import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFound } from "./middleware/notFound.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { meRouter } from "./modules/auth/me.routes.js";
import { requireAuth } from "./modules/auth/session.js";
import { googleRouter } from "./modules/google/google.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { reportsRouter } from "./modules/reports/reports.routes.js";

// Query strings are dropped from logs: OAuth callbacks carry one-time codes.
const requestLogger = pinoHttp({
  logger,
  serializers: { req: (req) => ({ method: req.method, url: req.url.split("?")[0] }) },
});

export function createApp() {
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(requestLogger);

  app.use("/health", healthRouter);
  app.use("/v1/auth", authRouter);
  app.use("/v1/me", requireAuth, meRouter);
  app.use("/v1/reports", requireAuth, reportsRouter);
  app.use("/v1", requireAuth, googleRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
