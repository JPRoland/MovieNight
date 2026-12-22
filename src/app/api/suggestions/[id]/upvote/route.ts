import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { getCommunitySettings } from "@/lib/settings/service";
import { checkUpvoteQuota } from "@/lib/suggestions/rules";
import { createClient } from "@/lib/supabase/server";
import type { Suggestion } from "@/types/database";

const paramsSchema = z.object({
  id: z.string().uuid(),
});

async function handleUpvoteMutation(
  action: "add" | "remove",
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

    const suggestionId = parsedParams.data.id;
    const supabase = await createClient();

    const { data: suggestion, error: fetchError } = await supabase
      .from("suggestions")
      .select("id, status")
      .eq("id", suggestionId)
      .maybeSingle<Pick<Suggestion, "id" | "status">>();

    if (fetchError) {
      return NextResponse.json(
        { error: "Failed to verify suggestion." },
        { status: 500 }
      );
    }

    if (!suggestion) {
      return NextResponse.json(
        { error: "Suggestion not found." },
        { status: 404 }
      );
    }

    if (suggestion.status !== "active") {
      return NextResponse.json(
        { error: "Only active suggestions can be upvoted." },
        { status: 400 }
      );
    }

    if (action === "add") {
      const settings = await getCommunitySettings();
      if (settings.max_active_upvotes_per_user !== null) {
        const { data: existingVote } = await supabase
          .from("suggestion_upvotes")
          .select("suggestion_id")
          .eq("suggestion_id", suggestionId)
          .eq("user_id", profile.id)
          .maybeSingle();

        if (!existingVote) {
          const { data: activeRows } = await supabase
            .from("suggestion_upvotes")
            .select("suggestion_id, suggestions!inner(status)")
            .eq("user_id", profile.id)
            .eq("suggestions.status", "active");

          const quotaCheck = checkUpvoteQuota({
            activeUpvoteCount: (activeRows ?? []).length,
            maxActiveUpvotesPerUser: settings.max_active_upvotes_per_user,
          });

          if (!quotaCheck.allowed) {
            return NextResponse.json(
              { error: quotaCheck.error },
              { status: 400 }
            );
          }
        }
      }

      const { error: upsertError } = await supabase
        .from("suggestion_upvotes")
        .upsert(
          {
            suggestion_id: suggestionId,
            user_id: profile.id,
          },
          { onConflict: "suggestion_id,user_id", ignoreDuplicates: true }
        );

      if (upsertError) {
        if (upsertError.code === "P0003") {
          return NextResponse.json(
            {
              error:
                upsertError.message ||
                "You have reached the active upvote limit.",
            },
            { status: 400 }
          );
        }
        return NextResponse.json(
          { error: "Failed to add upvote." },
          { status: 500 }
        );
      }
    } else {
      const { error: deleteError } = await supabase
        .from("suggestion_upvotes")
        .delete()
        .eq("suggestion_id", suggestionId)
        .eq("user_id", profile.id);

      if (deleteError) {
        return NextResponse.json(
          { error: "Failed to remove upvote." },
          { status: 500 }
        );
      }
    }

    const { count, error: countError } = await supabase
      .from("suggestion_upvotes")
      .select("user_id", { count: "exact", head: true })
      .eq("suggestion_id", suggestionId);

    if (countError) {
      return NextResponse.json(
        { error: "Failed to count upvotes." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      suggestionId,
      upvoted: action === "add",
      upvoteCount: count ?? 0,
    });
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

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpvoteMutation("add", context);
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpvoteMutation("remove", context);
}
