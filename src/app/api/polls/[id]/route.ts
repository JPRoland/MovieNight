import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { pollOptionInputSchema } from "@/app/api/polls/route";
import { isAdmin } from "@/lib/auth/roles";
import { AuthError, requireHost } from "@/lib/auth/session";
import { validatePollDeadline, validatePollOptions } from "@/lib/polls/rules";
import { getCommunitySettings, recordAdminAuditLog } from "@/lib/settings/service";
import { createClient } from "@/lib/supabase/server";
import type { Poll } from "@/types/database";

const paramsSchema = z.object({
  id: z.string().uuid(),
});

const patchPollSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("close"),
  }),
  z.object({
    action: z.literal("reopen"),
    closesAt: z.string().nullable().optional(),
  }),
  z.object({
    action: z.literal("publish"),
    title: z.string().trim().min(1).max(150).optional(),
    theme: z.string().trim().max(250).nullable().optional(),
    closesAt: z.string().nullable().optional(),
    options: z.array(pollOptionInputSchema).optional(),
  }),
  z.object({
    action: z.literal("update"),
    title: z.string().trim().min(1).max(150).optional(),
    theme: z.string().trim().max(250).nullable().optional(),
    closesAt: z.string().nullable().optional(),
    options: z.array(pollOptionInputSchema).optional(),
  }),
]);

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { profile } = await requireHost();
    const rawParams = await context.params;
    const parsedParams = paramsSchema.safeParse(rawParams);

    if (!parsedParams.success) {
      return NextResponse.json({ error: "Invalid poll ID." }, { status: 400 });
    }

    const rawBody = await request.json().catch(() => null);
    const parsedBody = patchPollSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: parsedBody.error.issues[0]?.message ?? "Invalid poll update." },
        { status: 400 }
      );
    }

    const pollId = parsedParams.data.id;
    const supabase = await createClient();

    const { data: existingPoll, error: fetchError } = await supabase
      .from("polls")
      .select("*")
      .eq("id", pollId)
      .maybeSingle<Poll>();

    if (fetchError) {
      return NextResponse.json(
        { error: "Failed to load poll." },
        { status: 500 }
      );
    }

    if (!existingPoll) {
      return NextResponse.json({ error: "Poll not found." }, { status: 404 });
    }

    const body = parsedBody.data;
    const settings = await getCommunitySettings();

    if (body.action === "close") {
      if (existingPoll.status === "draft") {
        return NextResponse.json(
          { error: "Draft polls cannot be closed before publishing." },
          { status: 400 }
        );
      }

      const { data: closedPoll, error: closeError } = await supabase.rpc(
        "finalize_poll",
        { target_poll_id: pollId }
      );

      if (closeError || !closedPoll) {
        return NextResponse.json(
          { error: closeError?.message ?? "Failed to close poll." },
          { status: 500 }
        );
      }

      return NextResponse.json({ poll: closedPoll });
    }

    if (body.action === "reopen") {
      if (!isAdmin(profile.role)) {
        return NextResponse.json(
          { error: "Only admins can reopen closed polls." },
          { status: 403 }
        );
      }

      if (existingPoll.status !== "closed") {
        return NextResponse.json(
          { error: "Only closed polls can be reopened." },
          { status: 400 }
        );
      }

      const defaultNextDeadline = new Date(
        Date.now() + settings.default_poll_duration_hours * 60 * 60 * 1000
      ).toISOString();
      const deadlineCheck = validatePollDeadline(
        body.closesAt || defaultNextDeadline
      );
      if (!deadlineCheck.ok) {
        return NextResponse.json(
          { error: deadlineCheck.error },
          { status: 400 }
        );
      }

      const { data: reopenedPoll, error: reopenError } = await supabase.rpc(
        "reopen_poll",
        {
          target_poll_id: pollId,
          next_closes_at: deadlineCheck.closesAtIso,
        }
      );

      if (reopenError || !reopenedPoll) {
        return NextResponse.json(
          { error: reopenError?.message ?? "Failed to reopen poll." },
          { status: 500 }
        );
      }

      await recordAdminAuditLog({
        actorId: profile.id,
        action: "poll_reopen",
        targetType: "poll",
        targetId: pollId,
        details: {
          title: existingPoll.title,
          closesAt: deadlineCheck.closesAtIso,
        },
      });

      return NextResponse.json({ poll: reopenedPoll });
    }

    if (existingPoll.status !== "draft") {
      return NextResponse.json(
        { error: "Only draft polls can be edited or published." },
        { status: 400 }
      );
    }

    if (body.options) {
      const optionsCheck = validatePollOptions(body.options, {
        minOptions: settings.min_poll_options,
        maxOptions: settings.max_poll_options,
      });
      if (!optionsCheck.ok) {
        return NextResponse.json(
          { error: optionsCheck.error },
          { status: 400 }
        );
      }

      const { error: deleteError } = await supabase
        .from("poll_options")
        .delete()
        .eq("poll_id", pollId);

      if (deleteError) {
        return NextResponse.json(
          { error: "Failed to replace poll options." },
          { status: 500 }
        );
      }

      const optionRows = body.options.map((opt, index) => ({
        poll_id: pollId,
        suggestion_id: opt.suggestionId ?? null,
        tmdb_id: opt.tmdbId,
        title: opt.title,
        release_year: opt.releaseYear,
        genres: opt.genres,
        overview: opt.overview,
        poster_path: opt.posterPath,
        position: index,
        is_winner: false,
      }));

      const { error: insertError } = await supabase
        .from("poll_options")
        .insert(optionRows);

      if (insertError) {
        return NextResponse.json(
          { error: "Failed to save updated poll options." },
          { status: 500 }
        );
      }
    }

    if (body.action === "publish") {
      const candidateClosesAt =
        body.closesAt !== undefined ? body.closesAt : existingPoll.closes_at;
      const deadlineCheck = validatePollDeadline(candidateClosesAt);
      if (!deadlineCheck.ok) {
        return NextResponse.json(
          { error: deadlineCheck.error },
          { status: 400 }
        );
      }

      const { count: optionCount } = await supabase
        .from("poll_options")
        .select("id", { count: "exact", head: true })
        .eq("poll_id", pollId);

      const countVal = optionCount ?? 0;
      if (countVal < settings.min_poll_options) {
        return NextResponse.json(
          {
            error: `Select at least ${settings.min_poll_options} movies before publishing.`,
          },
          { status: 400 }
        );
      }
      if (countVal > settings.max_poll_options) {
        return NextResponse.json(
          {
            error: `A poll can include at most ${settings.max_poll_options} movies.`,
          },
          { status: 400 }
        );
      }

      const { data: published, error: publishError } = await supabase
        .from("polls")
        .update({
          title: body.title ?? existingPoll.title,
          theme:
            body.theme !== undefined
              ? body.theme?.trim() || null
              : existingPoll.theme,
          status: "open",
          closes_at: deadlineCheck.closesAtIso,
          published_at: new Date().toISOString(),
        })
        .eq("id", pollId)
        .select("*")
        .single<Poll>();

      if (publishError || !published) {
        return NextResponse.json(
          { error: publishError?.message ?? "Failed to publish poll." },
          { status: 500 }
        );
      }

      return NextResponse.json({ poll: published });
    }

    // Draft update
    let nextClosesAt = existingPoll.closes_at;
    if (body.closesAt !== undefined) {
      if (body.closesAt === null || body.closesAt === "") {
        nextClosesAt = null;
      } else {
        const deadlineCheck = validatePollDeadline(body.closesAt);
        if (!deadlineCheck.ok) {
          return NextResponse.json(
            { error: deadlineCheck.error },
            { status: 400 }
          );
        }
        nextClosesAt = deadlineCheck.closesAtIso;
      }
    }

    const { data: updated, error: updateError } = await supabase
      .from("polls")
      .update({
        title: body.title ?? existingPoll.title,
        theme:
          body.theme !== undefined
            ? body.theme?.trim() || null
            : existingPoll.theme,
        closes_at: nextClosesAt,
      })
      .eq("id", pollId)
      .select("*")
      .single<Poll>();

    if (updateError || !updated) {
      return NextResponse.json(
        { error: updateError?.message ?? "Failed to update draft poll." },
        { status: 500 }
      );
    }

    return NextResponse.json({ poll: updated });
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
    const { profile } = await requireHost();
    const rawParams = await context.params;
    const parsedParams = paramsSchema.safeParse(rawParams);

    if (!parsedParams.success) {
      return NextResponse.json({ error: "Invalid poll ID." }, { status: 400 });
    }

    const pollId = parsedParams.data.id;
    const supabase = await createClient();

    const { data: poll, error: fetchError } = await supabase
      .from("polls")
      .select("id, title, status")
      .eq("id", pollId)
      .maybeSingle<Pick<Poll, "id" | "title" | "status">>();

    if (fetchError) {
      return NextResponse.json(
        { error: "Failed to load poll." },
        { status: 500 }
      );
    }

    if (!poll) {
      return NextResponse.json({ error: "Poll not found." }, { status: 404 });
    }

    if (poll.status !== "draft" && !isAdmin(profile.role)) {
      return NextResponse.json(
        { error: "Only admins can delete published or closed polls." },
        { status: 403 }
      );
    }

    const { error: deleteError } = await supabase
      .from("polls")
      .delete()
      .eq("id", pollId);

    if (deleteError) {
      return NextResponse.json(
        { error: "Failed to delete poll." },
        { status: 500 }
      );
    }

    if (poll.status !== "draft") {
      await recordAdminAuditLog({
        actorId: profile.id,
        action: "poll_delete",
        targetType: "poll",
        targetId: pollId,
        details: {
          title: poll.title,
          previousStatus: poll.status,
        },
      });
    }

    return NextResponse.json({ deletedId: pollId });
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
