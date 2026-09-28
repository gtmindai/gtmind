import { eq, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { connections, memberships, organizations, users } from "../../db/schema.js";
import { encrypt, randomToken, sha256 } from "../../lib/crypto.js";

const slugify = (value) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 40) || "workspace";

// Google Workspace accounts carry their company domain in `hd`.
const workspaceName = (profile) => profile.hd ?? `${profile.name ?? profile.email.split("@")[0]}'s workspace`;

// Creates or updates the user, their organization and the Google connection
// in one transaction, so a half-finished sign-in never leaves orphans.
export function completeGoogleSignIn({ profile, tokens, grantedScopes }) {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ email: profile.email.toLowerCase(), name: profile.name, avatarUrl: profile.picture })
      .onConflictDoUpdate({
        target: users.email,
        set: { name: sql`excluded.name`, avatarUrl: sql`excluded.avatar_url` },
      })
      .returning();

    const [membership] = await tx.select().from(memberships).where(eq(memberships.userId, user.id)).limit(1);
    let organizationId = membership?.organizationId;

    if (!organizationId) {
      const name = workspaceName(profile);
      const [organization] = await tx
        .insert(organizations)
        .values({ name, slug: `${slugify(name)}-${sha256(randomToken()).slice(0, 6)}` })
        .returning();
      await tx.insert(memberships).values({ organizationId: organization.id, userId: user.id, role: "owner" });
      organizationId = organization.id;
    }

    const tokenFields = {
      scopes: grantedScopes,
      accessTokenEnc: encrypt(tokens.access_token),
      tokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
      status: "active",
      ...(tokens.refresh_token && { refreshTokenEnc: encrypt(tokens.refresh_token) }),
    };

    const [connection] = await tx
      .insert(connections)
      .values({ organizationId, provider: "google", externalAccountId: profile.sub, ...tokenFields })
      .onConflictDoUpdate({
        target: [connections.organizationId, connections.provider, connections.externalAccountId],
        set: tokenFields,
      })
      .returning();

    return { user, organizationId, connection };
  });
}
