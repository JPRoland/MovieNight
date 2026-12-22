import type { User } from "@supabase/supabase-js";
import type { UserRole } from "@/types/database";

export function isAdmin(role: UserRole | null | undefined): boolean {
  return role === "admin";
}

export function hasHostAccess(role: UserRole | null | undefined): boolean {
  return role === "host" || role === "admin";
}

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
 * Precedence:
 * 1. ADMIN_DISCORD_IDS or existing 'admin' role -> 'admin'
 * 2. HOST_DISCORD_IDS or existing 'host' role -> 'host'
 * 3. Otherwise -> 'member'
 */
export function resolveBootstrapRole(
  discordId: string,
  existingRole: UserRole | null | undefined,
  hostIds: Set<string>,
  adminIds: Set<string> = new Set()
): UserRole {
  if (adminIds.has(discordId) || existingRole === "admin") {
    return "admin";
  }
  if (hostIds.has(discordId) || existingRole === "host") {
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
    avatarUrl:
      typeof rawAvatar === "string" && rawAvatar.length > 0 ? rawAvatar : null,
  };
}

export interface RoleChangeInput {
  actorRole: UserRole;
  actorId: string;
  targetId: string;
  targetCurrentRole: UserRole;
  targetIsBanned: boolean;
  newRole: UserRole;
  totalActiveAdminCount: number;
}

export type AdminMutationValidation =
  | { ok: true }
  | { ok: false; status: number; error: string };

export function validateRoleChange(
  input: RoleChangeInput
): AdminMutationValidation {
  if (!isAdmin(input.actorRole)) {
    return {
      ok: false,
      status: 403,
      error: "Only admins can manage member roles.",
    };
  }

  if (input.targetCurrentRole === input.newRole) {
    return { ok: true };
  }

  if (
    input.targetCurrentRole === "admin" &&
    !input.targetIsBanned &&
    input.newRole !== "admin" &&
    input.totalActiveAdminCount <= 1
  ) {
    return {
      ok: false,
      status: 400,
      error: "Cannot demote the last active admin.",
    };
  }

  return { ok: true };
}

export interface BanChangeInput {
  actorRole: UserRole;
  actorId: string;
  targetId: string;
  targetCurrentRole: UserRole;
  targetIsBanned: boolean;
  nextIsBanned: boolean;
  totalActiveAdminCount: number;
}

export function validateBanChange(
  input: BanChangeInput
): AdminMutationValidation {
  if (!isAdmin(input.actorRole)) {
    return {
      ok: false,
      status: 403,
      error: "Only admins can suspend or unsuspend members.",
    };
  }

  if (input.actorId === input.targetId && input.nextIsBanned) {
    return {
      ok: false,
      status: 400,
      error: "You cannot suspend your own account.",
    };
  }

  if (
    input.targetCurrentRole === "admin" &&
    !input.targetIsBanned &&
    input.nextIsBanned &&
    input.totalActiveAdminCount <= 1
  ) {
    return {
      ok: false,
      status: 400,
      error: "Cannot suspend the last active admin.",
    };
  }

  return { ok: true };
}

/**
 * Ensures post-login redirect targets are strictly same-origin relative paths.
 */
export function sanitizeRedirectPath(
  nextPath: string | null | undefined
): string {
  if (!nextPath || !nextPath.startsWith("/") || nextPath.startsWith("//")) {
    return "/";
  }
  return nextPath;
}
