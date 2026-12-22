import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AuthError, requireAdmin } from "@/lib/auth/session";
import { recordAdminAuditLog } from "@/lib/settings/service";
import {
  canRestoreSuggestion,
  mapSuggestionInsertError,
} from "@/lib/suggestions/rules";
import { createClient } from "@/lib/supabase/server";
import type { Suggestion } from "@/types/database";

const paramsSchema = z.object({
  id: z.string().uuid(),
});

export async function PATCH(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { profile } = await requireAdmin();
    const rawParams = await context.params;
    const parsedParams = paramsSchema.safeParse(rawParams);

    if (!parsedParams.success) {
      return NextResponse.json(
        { error: "Invalid suggestion ID." },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data: existing, error: fetchError } = await supabase
      .from("suggestions")
      .select("*")
      .eq("id", parsedParams.data.id)
      .maybeSingle<Suggestion>();

    if (fetchError) {
      return NextResponse.json(
        { error: "Failed to load suggestion." },
        { status: 500 }
      );
    }

    if (!existing) {
      return NextResponse.json(
        { error: "Suggestion not found." },
        { status: 404 }
      );
    }

    const check = canRestoreSuggestion(existing, profile);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: check.status });
    }

    const { data: updated, error: updateError } = await supabase
      .from("suggestions")
      .update({
        status: "active",
        watched_at: null,
      })
      .eq("id", existing.id)
      .select("*")
      .single<Suggestion>();

    if (updateError || !updated) {
      const mapped = mapSuggestionInsertError(updateError ?? {});
      return NextResponse.json(
        { error: mapped.error },
        { status: mapped.status }
      );
    }

    await recordAdminAuditLog({
      actorId: profile.id,
      action: "suggestion_restore",
      targetType: "suggestion",
      targetId: existing.id,
      details: {
        title: existing.title,
        previousStatus: existing.status,
      },
    });

    return NextResponse.json({ suggestion: updated });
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
