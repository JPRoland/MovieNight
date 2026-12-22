import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AuthError, requireAdmin } from "@/lib/auth/session";
import { getCommunitySettings, recordAdminAuditLog } from "@/lib/settings/service";
import { createClient } from "@/lib/supabase/server";
import type { CommunitySettings } from "@/types/database";

const updateSettingsSchema = z
  .object({
    maxActiveSuggestionsPerUser: z.number().int().min(1).max(100).nullable(),
    exemptStaffFromSuggestionLimit: z.boolean(),
    maxActiveUpvotesPerUser: z.number().int().min(1).max(100).nullable(),
    resuggestionCooldownDays: z.number().int().min(0).max(365),
    defaultPollDurationHours: z.number().int().min(1).max(720),
    minPollOptions: z.number().int().min(2).max(20),
    maxPollOptions: z.number().int().min(2).max(25),
    defaultAiThreshold: z.number().int().min(0).max(100),
    aiMatchingEnabled: z.boolean(),
  })
  .refine((data) => data.maxPollOptions >= data.minPollOptions, {
    message: "Max poll options must be at least min poll options.",
    path: ["maxPollOptions"],
  });

export async function GET() {
  const settings = await getCommunitySettings();
  return NextResponse.json({ settings });
}

export async function PATCH(request: NextRequest) {
  try {
    const { profile } = await requireAdmin();
    const rawBody = await request.json().catch(() => null);
    const parsed = updateSettingsSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid settings." },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const supabase = await createClient();

    const { data: settings, error } = await supabase
      .from("community_settings")
      .upsert(
        {
          id: 1,
          max_active_suggestions_per_user: input.maxActiveSuggestionsPerUser,
          exempt_staff_from_suggestion_limit:
            input.exemptStaffFromSuggestionLimit,
          max_active_upvotes_per_user: input.maxActiveUpvotesPerUser,
          resuggestion_cooldown_days: input.resuggestionCooldownDays,
          default_poll_duration_hours: input.defaultPollDurationHours,
          min_poll_options: input.minPollOptions,
          max_poll_options: input.maxPollOptions,
          default_ai_threshold: input.defaultAiThreshold,
          ai_matching_enabled: input.aiMatchingEnabled,
          updated_by: profile.id,
        },
        { onConflict: "id" }
      )
      .select("*")
      .single<CommunitySettings>();

    if (error || !settings) {
      return NextResponse.json(
        { error: error?.message ?? "Failed to update community settings." },
        { status: 500 }
      );
    }

    await recordAdminAuditLog({
      actorId: profile.id,
      action: "settings_update",
      targetType: "settings",
      targetId: "1",
      details: {
        maxActiveSuggestionsPerUser: input.maxActiveSuggestionsPerUser,
        exemptStaffFromSuggestionLimit: input.exemptStaffFromSuggestionLimit,
        maxActiveUpvotesPerUser: input.maxActiveUpvotesPerUser,
        resuggestionCooldownDays: input.resuggestionCooldownDays,
        defaultPollDurationHours: input.defaultPollDurationHours,
        minPollOptions: input.minPollOptions,
        maxPollOptions: input.maxPollOptions,
        defaultAiThreshold: input.defaultAiThreshold,
        aiMatchingEnabled: input.aiMatchingEnabled,
      },
    });

    return NextResponse.json({ settings });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Internal server error." },
      { status: 500 }
    );
  }
}
