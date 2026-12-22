import { NextResponse, type NextRequest } from "next/server";
import {
  extractDiscordIdentity,
  resolveBootstrapRole,
  sanitizeRedirectPath,
} from "@/lib/auth/roles";
import { getAdminDiscordIds, getHostDiscordIds } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { UserRole } from "@/types/database";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const nextPath = sanitizeRedirectPath(searchParams.get("next"));

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=missing_code`);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user) {
    return NextResponse.redirect(`${origin}/login?error=oauth_failed`);
  }

  const identity = extractDiscordIdentity(data.user);
  const hostIds = getHostDiscordIds();
  const adminIds = getAdminDiscordIds();

  try {
    const admin = createAdminClient();
    const { data: existingProfile } = await admin
      .from("profiles")
      .select("role")
      .eq("id", data.user.id)
      .maybeSingle<{ role: UserRole }>();

    const role = resolveBootstrapRole(
      identity.discordId,
      existingProfile?.role ?? null,
      hostIds,
      adminIds
    );

    const { error: upsertError } = await admin.from("profiles").upsert(
      {
        id: data.user.id,
        discord_id: identity.discordId,
        username: identity.username,
        avatar_url: identity.avatarUrl,
        role,
      },
      { onConflict: "id" }
    );

    if (upsertError) {
      return NextResponse.redirect(`${origin}/login?error=profile_sync_failed`);
    }
  } catch {
    return NextResponse.redirect(`${origin}/login?error=server_config`);
  }

  return NextResponse.redirect(`${origin}${nextPath}`);
}
