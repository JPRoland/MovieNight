import type { User } from "@supabase/supabase-js";
import { hasHostAccess, isAdmin } from "@/lib/auth/roles";
import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

export class AuthError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

export interface SessionContext {
  user: User | null;
  profile: Profile | null;
}

export async function getCurrentSession(): Promise<SessionContext> {
  if (!isSupabaseConfigured()) {
    return { user: null, profile: null };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { user: null, profile: null };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle<Profile>();

  return {
    user,
    profile: profile ?? null,
  };
}

export async function requireAuth(): Promise<{ user: User; profile: Profile }> {
  const { user, profile } = await getCurrentSession();

  if (!user || !profile) {
    throw new AuthError("Authentication required.", 401);
  }

  if (profile.is_banned) {
    throw new AuthError(
      "Your account has been suspended from Movie Night.",
      403
    );
  }

  return { user, profile };
}

export async function requireHost(): Promise<{ user: User; profile: Profile }> {
  const { user, profile } = await requireAuth();

  if (!hasHostAccess(profile.role)) {
    throw new AuthError("Host or admin permissions required.", 403);
  }

  return { user, profile };
}

export async function requireAdmin(): Promise<{ user: User; profile: Profile }> {
  const { user, profile } = await requireAuth();

  if (!isAdmin(profile.role)) {
    throw new AuthError("Admin permissions required.", 403);
  }

  return { user, profile };
}
