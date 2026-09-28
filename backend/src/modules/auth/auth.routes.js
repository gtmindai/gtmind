import { Router } from "express";
import { env } from "../../config/env.js";
import { randomToken, sha256 } from "../../lib/crypto.js";
import { HttpError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { enqueueSourceSync } from "../../jobs/queue.js";
import { buildAuthUrl, exchangeCode, fetchUserInfo, SCOPES } from "../google/client.js";
import { discoverSources } from "../google/sources.service.js";
import { completeGoogleSignIn } from "./auth.service.js";
import { createSession, destroySession } from "./session.js";

export const authRouter = Router();

const OAUTH_COOKIE = "gtm_oauth";
const oauthCookieOptions = {
  httpOnly: true,
  secure: env.isProduction,
  sameSite: "lax",
  path: "/v1/auth/google",
};

authRouter.get("/google/start", (_req, res) => {
  const state = randomToken(16);
  const verifier = randomToken(32);
  res.cookie(OAUTH_COOKIE, `${state}.${verifier}`, { ...oauthCookieOptions, maxAge: 10 * 60 * 1000 });
  res.redirect(buildAuthUrl({ state, codeChallenge: sha256(verifier, "base64url") }));
});

authRouter.get("/google/callback", async (req, res) => {
  const [savedState, verifier] = (req.cookies?.[OAUTH_COOKIE] ?? "").split(".");
  res.clearCookie(OAUTH_COOKIE, oauthCookieOptions);

  if (req.query.error) throw new HttpError(400, `Google sign-in was not completed: ${req.query.error}`, "oauth_denied");
  if (!savedState || savedState !== req.query.state) {
    throw new HttpError(400, "Sign-in link expired or was tampered with. Start again.", "invalid_state");
  }

  const tokens = await exchangeCode({ code: String(req.query.code), codeVerifier: verifier });
  const profile = await fetchUserInfo(tokens.access_token);
  if (!profile.email_verified) throw new HttpError(403, "Your Google email address isn't verified", "unverified_email");

  const grantedScopes = (tokens.scope ?? "").split(" ").filter(Boolean);
  const { user, connection } = await completeGoogleSignIn({ profile, tokens, grantedScopes });
  await createSession(res, user.id);

  // Discovery and syncing must never block sign-in.
  try {
    const { sources } = await discoverSources(connection);
    await Promise.all(sources.filter((s) => s.enabled).map((s) => enqueueSourceSync(s.id)));
  } catch (err) {
    logger.warn({ err, connectionId: connection.id }, "post sign-in discovery failed");
  }

  const missing = Object.values(SCOPES).filter((scope) => !grantedScopes.includes(scope));
  if (missing.length) logger.info({ userId: user.id, missing }, "signed in without all data scopes");

  res.redirect(env.APP_URL ?? `${env.apiUrl}/v1/me`);
});

authRouter.post("/logout", async (req, res) => {
  await destroySession(req, res);
  res.status(204).end();
});
