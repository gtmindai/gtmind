import { eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import { connections } from "../../db/schema.js";
import { decrypt, encrypt } from "../../lib/crypto.js";
import { GoogleApiError, refreshAccessToken } from "./client.js";

const EARLY_REFRESH_MS = 60_000;

// Returns a valid access token, refreshing and saving a new one when needed.
export async function getAccessToken(connection) {
  const expiresAt = connection.tokenExpiresAt?.getTime() ?? 0;
  if (connection.accessTokenEnc && expiresAt - EARLY_REFRESH_MS > Date.now()) {
    return decrypt(connection.accessTokenEnc);
  }
  if (!connection.refreshTokenEnc) throw new Error("Google connection has no refresh token; sign in again");

  try {
    const tokens = await refreshAccessToken(decrypt(connection.refreshTokenEnc));
    const update = {
      accessTokenEnc: encrypt(tokens.access_token),
      tokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
      status: "active",
    };
    await db.update(connections).set(update).where(eq(connections.id, connection.id));
    Object.assign(connection, update);
    return tokens.access_token;
  } catch (err) {
    if (err instanceof GoogleApiError && err.reason === "invalid_grant") {
      await db.update(connections).set({ status: "error" }).where(eq(connections.id, connection.id));
    }
    throw err;
  }
}
