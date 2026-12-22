import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { AdminAuditLog, CommunitySettings } from "@/types/database";

export const DEFAULT_COMMUNITY_SETTINGS: CommunitySettings = {
  id: 1,
  max_active_suggestions_per_user: null,
  exempt_staff_from_suggestion_limit: true,
  max_active_upvotes_per_user: null,
  resuggestion_cooldown_days: 0,
  default_poll_duration_hours: 48,
  min_poll_options: 2,
  max_poll_options: 12,
  default_ai_threshold: 60,
  ai_matching_enabled: true,
  updated_by: null,
  updated_at: new Date(0).toISOString(),
};

export async function getCommunitySettings(): Promise<CommunitySettings> {
  if (!isSupabaseConfigured()) {
    return DEFAULT_COMMUNITY_SETTINGS;
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("community_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle<CommunitySettings>();

  if (error || !data) {
    return DEFAULT_COMMUNITY_SETTINGS;
  }

  return data;
}

export async function recordAdminAuditLog(params: {
  actorId: string;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  if (!isSupabaseConfigured()) {
    return;
  }

  const supabase = await createClient();
  const { error } = await supabase.from("admin_audit_logs").insert({
    actor_id: params.actorId,
    action: params.action,
    target_type: params.targetType ?? null,
    target_id: params.targetId ?? null,
    details: params.details ?? {},
  });

  if (error) {
    console.error("Failed to record admin audit log:", error.message);
  }
}

export interface AuditLogWithActor extends AdminAuditLog {
  actor: {
    id: string;
    username: string;
  } | null;
}

export async function listAdminAuditLogs(
  limit = 40
): Promise<AuditLogWithActor[]> {
  if (!isSupabaseConfigured()) {
    return [];
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("admin_audit_logs")
    .select(
      `
      id,
      actor_id,
      action,
      target_type,
      target_id,
      details,
      created_at,
      actor:profiles!admin_audit_logs_actor_id_fkey (
        id,
        username
      )
    `
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error || !data) {
    return [];
  }

  return (
    data as unknown as Array<
      AdminAuditLog & {
        actor:
          | { id: string; username: string }
          | Array<{ id: string; username: string }>
          | null;
      }
    >
  ).map((row) => ({
    ...row,
    actor: Array.isArray(row.actor) ? row.actor[0] ?? null : row.actor ?? null,
  }));
}
