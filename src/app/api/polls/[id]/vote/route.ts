import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { canVoteOnPoll } from "@/lib/polls/rules";
import { finalizePollIfExpired, getPollDetails } from "@/lib/polls/service";
import { createClient } from "@/lib/supabase/server";
import type { Poll } from "@/types/database";

const paramsSchema = z.object({
  id: z.string().uuid(),
});

const voteBodySchema = z.object({
  pollOptionId: z.string().uuid("Invalid poll option ID."),
});

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { profile } = await requireAuth();
    const rawParams = await context.params;
    const parsedParams = paramsSchema.safeParse(rawParams);

    if (!parsedParams.success) {
      return NextResponse.json({ error: "Invalid poll ID." }, { status: 400 });
    }

    const rawBody = await request.json().catch(() => null);
    const parsedBody = voteBodySchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: parsedBody.error.issues[0]?.message ?? "Invalid vote payload." },
        { status: 400 }
      );
    }

    const pollId = parsedParams.data.id;
    const { pollOptionId } = parsedBody.data;
    const supabase = await createClient();

    const { data: poll, error: pollError } = await supabase
      .from("polls")
      .select("*")
      .eq("id", pollId)
      .maybeSingle<Poll>();

    if (pollError) {
      return NextResponse.json(
        { error: "Failed to load poll." },
        { status: 500 }
      );
    }

    if (!poll) {
      return NextResponse.json({ error: "Poll not found." }, { status: 404 });
    }

    const currentPoll = await finalizePollIfExpired(poll);
    const voteCheck = canVoteOnPoll(currentPoll);
    if (!voteCheck.ok) {
      return NextResponse.json(
        { error: voteCheck.error },
        { status: voteCheck.status }
      );
    }

    const { data: optionExists } = await supabase
      .from("poll_options")
      .select("id")
      .eq("id", pollOptionId)
      .eq("poll_id", pollId)
      .maybeSingle();

    if (!optionExists) {
      return NextResponse.json(
        { error: "Selected movie option does not belong to this poll." },
        { status: 400 }
      );
    }

    const { error: upsertError } = await supabase.from("poll_votes").upsert(
      {
        poll_id: pollId,
        poll_option_id: pollOptionId,
        user_id: profile.id,
      },
      { onConflict: "poll_id,user_id" }
    );

    if (upsertError) {
      return NextResponse.json(
        { error: upsertError.message || "Failed to record vote." },
        { status: 500 }
      );
    }

    const details = await getPollDetails(pollId, profile.id);
    return NextResponse.json({ details });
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

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { profile } = await requireAuth();
    const rawParams = await context.params;
    const parsedParams = paramsSchema.safeParse(rawParams);

    if (!parsedParams.success) {
      return NextResponse.json({ error: "Invalid poll ID." }, { status: 400 });
    }

    const pollId = parsedParams.data.id;
    const supabase = await createClient();

    const { data: poll } = await supabase
      .from("polls")
      .select("*")
      .eq("id", pollId)
      .maybeSingle<Poll>();

    if (!poll) {
      return NextResponse.json({ error: "Poll not found." }, { status: 404 });
    }

    const currentPoll = await finalizePollIfExpired(poll);
    const voteCheck = canVoteOnPoll(currentPoll);
    if (!voteCheck.ok) {
      return NextResponse.json(
        { error: voteCheck.error },
        { status: voteCheck.status }
      );
    }

    const { error: deleteError } = await supabase
      .from("poll_votes")
      .delete()
      .eq("poll_id", pollId)
      .eq("user_id", profile.id);

    if (deleteError) {
      return NextResponse.json(
        { error: "Failed to remove vote." },
        { status: 500 }
      );
    }

    const details = await getPollDetails(pollId, profile.id);
    return NextResponse.json({ details });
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
