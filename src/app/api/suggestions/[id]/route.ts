import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { canArchiveSuggestion } from "@/lib/suggestions/rules";
import { createClient } from "@/lib/supabase/server";
import type { Suggestion } from "@/types/database";

const paramsSchema = z.object({
  id: z.string().uuid(),
});

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { profile } = await requireAuth();
    const rawParams = await context.params;
    const parsedParams = paramsSchema.safeParse(rawParams);

    if (!parsedParams.success) {
      return NextResponse.json(
        { error: "Invalid suggestion ID." },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data: suggestion, error: fetchError } = await supabase
      .from("suggestions")
      .select("id, suggested_by, status")
      .eq("id", parsedParams.data.id)
      .maybeSingle<Pick<Suggestion, "id" | "suggested_by" | "status">>();

    if (fetchError) {
      return NextResponse.json(
        { error: "Failed to load suggestion." },
        { status: 500 }
      );
    }

    if (!suggestion) {
      return NextResponse.json(
        { error: "Suggestion not found." },
        { status: 404 }
      );
    }

    const check = canArchiveSuggestion(suggestion, profile);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: check.status });
    }

    const { error: updateError } = await supabase
      .from("suggestions")
      .update({ status: "archived" })
      .eq("id", suggestion.id);

    if (updateError) {
      return NextResponse.json(
        { error: "Failed to remove suggestion." },
        { status: 500 }
      );
    }

    return NextResponse.json({ archivedId: suggestion.id });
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
