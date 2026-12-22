import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AuthError, requireHost } from "@/lib/auth/session";
import { validatePollDeadline, validatePollOptions } from "@/lib/polls/rules";
import { getCommunitySettings } from "@/lib/settings/service";
import { createClient } from "@/lib/supabase/server";
import type { Poll } from "@/types/database";

export const pollOptionInputSchema = z.object({
  suggestionId: z.string().uuid().nullable().optional(),
  tmdbId: z.number().int().positive(),
  title: z.string().trim().min(1).max(300),
  releaseYear: z.number().int().min(1888).max(2100).nullable(),
  genres: z.array(z.string().trim().min(1).max(60)).max(15).default([]),
  overview: z.string().trim().max(4000).default(""),
  posterPath: z.string().trim().max(300).nullable(),
});

const createPollSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Poll title is required.")
    .max(150, "Poll title is too long."),
  theme: z.string().trim().max(250).nullable().optional(),
  status: z.enum(["draft", "open"]).default("open"),
  closesAt: z.string().nullable().optional(),
  options: z.array(pollOptionInputSchema),
});

export async function POST(request: NextRequest) {
  try {
    const { profile } = await requireHost();
    const rawBody = await request.json().catch(() => null);
    const parsed = createPollSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid poll payload." },
        { status: 400 }
      );
    }

    const { title, theme, status, closesAt, options } = parsed.data;
    const settings = await getCommunitySettings();
    const optionsCheck = validatePollOptions(options, {
      minOptions: settings.min_poll_options,
      maxOptions: settings.max_poll_options,
    });
    if (!optionsCheck.ok) {
      return NextResponse.json({ error: optionsCheck.error }, { status: 400 });
    }

    let validatedClosesAt: string | null = null;
    if (status === "open" || closesAt) {
      const deadlineCheck = validatePollDeadline(closesAt);
      if (!deadlineCheck.ok) {
        return NextResponse.json(
          { error: deadlineCheck.error },
          { status: 400 }
        );
      }
      validatedClosesAt = deadlineCheck.closesAtIso;
    }

    const supabase = await createClient();

    const suggestionIds = options
      .map((opt) => opt.suggestionId)
      .filter((id): id is string => Boolean(id));

    let validSuggestionIds = new Set<string>();
    if (suggestionIds.length > 0) {
      const { data: existingSuggestions } = await supabase
        .from("suggestions")
        .select("id")
        .in("id", suggestionIds);

      validSuggestionIds = new Set(
        (existingSuggestions ?? []).map((row) => row.id as string)
      );
    }

    const nowIso = new Date().toISOString();
    const { data: poll, error: pollError } = await supabase
      .from("polls")
      .insert({
        title,
        theme: theme?.trim() || null,
        status,
        created_by: profile.id,
        closes_at: validatedClosesAt,
        published_at: status === "open" ? nowIso : null,
      })
      .select("*")
      .single<Poll>();

    if (pollError || !poll) {
      return NextResponse.json(
        { error: pollError?.message ?? "Failed to create poll." },
        { status: 500 }
      );
    }

    const optionRows = options.map((opt, index) => ({
      poll_id: poll.id,
      suggestion_id:
        opt.suggestionId && validSuggestionIds.has(opt.suggestionId)
          ? opt.suggestionId
          : null,
      tmdb_id: opt.tmdbId,
      title: opt.title,
      release_year: opt.releaseYear,
      genres: opt.genres,
      overview: opt.overview,
      poster_path: opt.posterPath,
      position: index,
      is_winner: false,
    }));

    const { error: optionsError } = await supabase
      .from("poll_options")
      .insert(optionRows);

    if (optionsError) {
      await supabase.from("polls").delete().eq("id", poll.id);
      return NextResponse.json(
        { error: "Failed to save poll movie options." },
        { status: 500 }
      );
    }

    return NextResponse.json({ poll }, { status: 201 });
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
