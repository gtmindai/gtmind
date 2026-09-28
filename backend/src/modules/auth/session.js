import { and, eq, gt } from "drizzle-orm";
import { env } from "../../config/env.js";
import { db } from "../../db/client.js";
import { memberships, sessions, users } from "../../db/schema.js";
import { randomToken, sha256 } from "../../lib/crypto.js";
import { HttpError } from "../../lib/errors.js";

const COOKIE = "gtm_session";
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

const cookieOptions = () => ({
  httpOnly: true,
  secure: env.isProduction,
  sameSite: "lax",
  path: "/",
  domain: env.COOKIE_DOMAIN,
});

export async function createSession(res, userId) {
  const token = randomToken();
  await db.insert(sessions).values({ id: sha256(token), userId, expiresAt: new Date(Date.now() + TTL_MS) });
  res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: TTL_MS });
}

export async function destroySession(req, res) {
  const token = req.cookies?.[COOKIE];
  if (token) await db.delete(sessions).where(eq(sessions.id, sha256(token)));
  res.clearCookie(COOKIE, cookieOptions());
}

// Loads req.user and req.orgId from the session cookie, or responds 401.
export async function requireAuth(req, _res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) throw new HttpError(401, "Sign in first", "unauthorized");

  const [row] = await db
    .select({ user: users, organizationId: memberships.organizationId })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(memberships, eq(memberships.userId, users.id))
    .where(and(eq(sessions.id, sha256(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);

  if (!row) throw new HttpError(401, "Session expired, sign in again", "unauthorized");
  req.user = row.user;
  req.orgId = row.organizationId;
  next();
}
