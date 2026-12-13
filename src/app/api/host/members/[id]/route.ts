import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { validateRoleChange } from "@/lib/auth/roles";
import { AuthError, requireHost } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

const paramsSchema = z.object({
  id: z.string().uuid(),
});

const bodySchema = z.object({
  role: z.enum(["member", "host"]),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { profile: actor } = await requireHost();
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
        { error: "Role must be either 'member' or 'host'." },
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

    const { count: hostCount, error: countError } = await supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "host");

    if (countError) {
      return NextResponse.json(
        { error: "Failed to verify host count." },
        { status: 500 }
      );
    }

    const check = validateRoleChange({
      actorRole: actor.role,
      actorId: actor.id,
      targetId: target.id,
      targetCurrentRole: target.role,
      newRole: parsedBody.data.role,
      totalHostCount: hostCount ?? 0,
    });

    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: check.status });
    }

    const { data: updated, error: updateError } = await supabase
      .from("profiles")
      .update({ role: parsedBody.data.role })
      .eq("id", target.id)
      .select("*")
      .single<Profile>();

    if (updateError) {
      return NextResponse.json(
        { error: updateError.message || "Failed to update role." },
        { status: 400 }
      );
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
