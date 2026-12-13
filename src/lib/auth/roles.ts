import type { User } from "@supabase/supabase-js";
import type { UserRole } from "@/types/database";

export function parseHostDiscordIds(raw: string | undefined): Set<string> {
  if (!raw) {
    return new Set();
  }
  return new Set(
    raw
      .split(",")
      .map((id) => id.trim())
      .filter((id) => id.length > 0)
  );
}

/**
 * Resolves the role to assign during Discord OAuth sign-in.
 * - Users listed in HOST_DISCORD_IDS are always granted 'host'.
 * - Existing 'host' users retain their role even if not listed in env.
 * - All other users default to 'member'.
 */
export function resolveBootstrapRole(
  discordId: string,
  existingRole: UserRole | null | undefined,
  hostIds: Set<string>
): UserRole {
  if (hostIds.has(discordId)) {
    return "host";
  }
  if (existingRole === "host") {
    return "host";
  }
  return "member";
}

export interface DiscordIdentity {
  discordId: string;
  username: string;
  avatarUrl: string | null;
}

export function extractDiscordIdentity(user: User): DiscordIdentity {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const discordIdentity = user.identities?.find(
    (identity) => identity.provider === "discord"
  );
  const identityData = (discordIdentity?.identity_data ?? {}) as Record<
    string,
    unknown
  >;

  const rawDiscordId =
    meta.provider_id ??
    meta.sub ??
    identityData.provider_id ??
    identityData.sub ??
    discordIdentity?.id ??
    user.id;

  const rawUsername =
    meta.full_name ??
    meta.name ??
    meta.preferred_username ??
    meta.custom_claims?.toString() ??
    identityData.full_name ??
    identityData.username ??
    user.email ??
    "Discord Member";

  const rawAvatar =
    meta.avatar_url ??
    meta.picture ??
    identityData.avatar_url ??
    null;

  return {
    discordId: String(rawDiscordId),
    username: String(rawUsername),
    avatarUrl: typeof rawAvatar === "string" && rawAvatar.length > 0 ? rawAvatar : null,
  };
}

export interface RoleChangeInput {
  actorRole: UserRole;
  actorId: string;
  targetId: string;
  targetCurrentRole: UserRole;
  newRole: UserRole;
  totalHostCount: number;
}

export type RoleChangeValidation =
  | { ok: true }
  | { ok: false; status: number; error: string };

export function validateRoleChange(input: RoleChangeInput): RoleChangeValidation {
  if (input.actorRole !== "host") {
    return {
      ok: false,
      status: 403,
      error: "Only hosts can manage member roles.",
    };
  }

  if (input.targetCurrentRole === input.newRole) {
    return { ok: true };
  }

  if (
    input.targetCurrentRole === "host" &&
    input.newRole === "member" &&
    input.totalHostCount <= 1
  ) {
    return {
      ok: false,
      status: 400,
      error: "Cannot demote the last remaining host.",
    };
  }

  return { ok: true };
}

/**
 * Ensures post-login redirect targets are strictly same-origin relative paths.
 */
export function sanitizeRedirectPath(nextPath: string | null | undefined): string {
  if (!nextPath || !nextPath.startsWith("/") || nextPath.startsWith("//")) {
    return "/";
  }
  return nextPath;
}
