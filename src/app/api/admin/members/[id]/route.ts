import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { validateBanChange, validateRoleChange } from "@/lib/auth/roles";
import { AuthError, requireAdmin } from "@/lib/auth/session";
import { recordAdminAuditLog } from "@/lib/settings/service";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

const paramsSchema = z.object({
  id: z.string().uuid(),
});

const bodySchema = z
  .object({
    role: z.enum(["member", "host", "admin"]).optional(),
    isBanned: z.boolean().optional(),
  })
  .refine(
    (data) => data.role !== undefined || data.isBanned !== undefined,
    "Provide a role or suspension status to update."
  );

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { profile: actor } = await requireAdmin();
    const rawParams = await context.params;
    const parsedParams = paramsSchema.safeParse(rawParams);

    if (!parsedParams.success) {
      return NextResponse.json(
        { error: "Invalid member ID." },
        { status: 400 }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsedBody = bodySchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error:
            parsedBody.error.issues[0]?.message ?? "Invalid member update.",
        },
        { status: 400 }
      );
    }

    const supabase = await createClient();

    const { data: target, error: targetError } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", parsedParams.data.id)
      .maybeSingle<Profile>();

    if (targetError) {
      return NextResponse.json(
        { error: "Failed to load member profile." },
        { status: 500 }
      );
    }

    if (!target) {
      return NextResponse.json({ error: "Member not found." }, { status: 404 });
    }

    const { count: activeAdminCount, error: countError } = await supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "admin")
      .eq("is_banned", false);

    if (countError) {
      return NextResponse.json(
        { error: "Failed to verify active admin count." },
        { status: 500 }
      );
    }

    const totalActiveAdminCount = activeAdminCount ?? 0;
    const nextRole = parsedBody.data.role ?? target.role;
    const nextIsBanned = parsedBody.data.isBanned ?? target.is_banned;

    if (parsedBody.data.role !== undefined) {
      const roleCheck = validateRoleChange({
        actorRole: actor.role,
        actorId: actor.id,
        targetId: target.id,
        targetCurrentRole: target.role,
        targetIsBanned: target.is_banned,
        newRole: nextRole,
        totalActiveAdminCount,
      });

      if (!roleCheck.ok) {
        return NextResponse.json(
          { error: roleCheck.error },
          { status: roleCheck.status }
        );
      }
    }

    if (parsedBody.data.isBanned !== undefined) {
      const banCheck = validateBanChange({
        actorRole: actor.role,
        actorId: actor.id,
        targetId: target.id,
        targetCurrentRole: target.role,
        targetIsBanned: target.is_banned,
        nextIsBanned,
        totalActiveAdminCount,
      });

      if (!banCheck.ok) {
        return NextResponse.json(
          { error: banCheck.error },
          { status: banCheck.status }
        );
      }
    }

    const updates: Partial<Profile> = {};
    if (parsedBody.data.role !== undefined) {
      updates.role = nextRole;
    }
    if (parsedBody.data.isBanned !== undefined) {
      updates.is_banned = nextIsBanned;
      updates.banned_at = nextIsBanned ? new Date().toISOString() : null;
    }

    const { data: updated, error: updateError } = await supabase
      .from("profiles")
      .update(updates)
      .eq("id", target.id)
      .select("*")
      .single<Profile>();

    if (updateError || !updated) {
      return NextResponse.json(
        { error: updateError?.message || "Failed to update member." },
        { status: 400 }
      );
    }

    if (parsedBody.data.role !== undefined && target.role !== updated.role) {
      await recordAdminAuditLog({
        actorId: actor.id,
        action: "role_change",
        targetType: "profile",
        targetId: target.id,
        details: {
          username: target.username,
          fromRole: target.role,
          toRole: updated.role,
        },
      });
    }

    if (
      parsedBody.data.isBanned !== undefined &&
      target.is_banned !== updated.is_banned
    ) {
      await recordAdminAuditLog({
        actorId: actor.id,
        action: updated.is_banned ? "member_ban" : "member_unban",
        targetType: "profile",
        targetId: target.id,
        details: {
          username: target.username,
        },
      });
    }

    return NextResponse.json({ profile: updated });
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
