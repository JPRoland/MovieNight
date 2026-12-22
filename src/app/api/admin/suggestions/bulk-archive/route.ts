import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AuthError, requireAdmin } from "@/lib/auth/session";
import { recordAdminAuditLog } from "@/lib/settings/service";
import { createClient } from "@/lib/supabase/server";

const bulkArchiveSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("zero_upvotes"),
  }),
  z.object({
    mode: z.literal("older_than_days"),
    olderThanDays: z.number().int().min(1).max(365),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const { profile } = await requireAdmin();
    const rawBody = await request.json().catch(() => null);
    const parsed = bulkArchiveSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Invalid bulk archive request.",
        },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const body = parsed.data;
    let targetIds: string[] = [];

    if (body.mode === "zero_upvotes") {
      const { data: activeRows, error } = await supabase
        .from("suggestions")
        .select("id, suggestion_upvotes(user_id)")
        .eq("status", "active");

      if (error) {
        return NextResponse.json(
          { error: "Failed to scan active suggestions." },
          { status: 500 }
        );
      }

      targetIds = (
        (activeRows ?? []) as Array<{
          id: string;
          suggestion_upvotes: Array<{ user_id: string }> | null;
        }>
      )
        .filter((row) => (row.suggestion_upvotes?.length ?? 0) === 0)
        .map((row) => row.id);
    } else {
      const cutoffIso = new Date(
        Date.now() - body.olderThanDays * 24 * 60 * 60 * 1000
      ).toISOString();

      const { data: staleRows, error } = await supabase
        .from("suggestions")
        .select("id")
        .eq("status", "active")
        .lt("created_at", cutoffIso);

      if (error) {
        return NextResponse.json(
          { error: "Failed to scan stale suggestions." },
          { status: 500 }
        );
      }

      targetIds = (staleRows ?? []).map((row) => row.id as string);
    }

    if (targetIds.length === 0) {
      return NextResponse.json({ archivedCount: 0 });
    }

    const { error: updateError } = await supabase
      .from("suggestions")
      .update({ status: "archived" })
      .in("id", targetIds);

    if (updateError) {
      return NextResponse.json(
        { error: "Failed to archive suggestions." },
        { status: 500 }
      );
    }

    await recordAdminAuditLog({
      actorId: profile.id,
      action: "suggestions_bulk_archive",
      targetType: "suggestion",
      details: {
        mode: body.mode,
        olderThanDays:
          body.mode === "older_than_days" ? body.olderThanDays : undefined,
        archivedCount: targetIds.length,
      },
    });

    return NextResponse.json({ archivedCount: targetIds.length });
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
