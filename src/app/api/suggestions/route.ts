import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { getCommunitySettings } from "@/lib/settings/service";
import {
  checkResuggestionCooldown,
  checkSuggestionQuota,
  mapSuggestionInsertError,
  type SuggestionWithMeta,
} from "@/lib/suggestions/rules";
import { createClient } from "@/lib/supabase/server";
import { getTmdbMovieDetails, TmdbError } from "@/lib/tmdb/client";
import type { Suggestion } from "@/types/database";

const createSuggestionSchema = z.object({
  tmdbId: z.number().int().positive("A valid TMDB movie ID is required."),
});

export async function POST(request: NextRequest) {
  try {
    const { profile } = await requireAuth();

    const rawBody = await request.json().catch(() => null);
    const parsed = createSuggestionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body." },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const settings = await getCommunitySettings();

    const { count: userActiveCount, error: countError } = await supabase
      .from("suggestions")
      .select("id", { count: "exact", head: true })
      .eq("suggested_by", profile.id)
      .eq("status", "active");

    if (countError) {
      return NextResponse.json(
        { error: "Failed to check your active suggestion quota." },
        { status: 500 }
      );
    }

    const quota = checkSuggestionQuota({
      activeCount: userActiveCount ?? 0,
      maxActiveSuggestionsPerUser: settings.max_active_suggestions_per_user,
      exemptStaffFromSuggestionLimit:
        settings.exempt_staff_from_suggestion_limit,
      actorRole: profile.role,
    });

    if (!quota.allowed) {
      return NextResponse.json({ error: quota.error }, { status: 400 });
    }

    if (settings.resuggestion_cooldown_days > 0) {
      const { data: latestWatched } = await supabase
        .from("suggestions")
        .select("watched_at")
        .eq("tmdb_id", parsed.data.tmdbId)
        .eq("status", "watched")
        .not("watched_at", "is", null)
        .order("watched_at", { ascending: false })
        .limit(1)
        .maybeSingle<{ watched_at: string }>();

      const cooldown = checkResuggestionCooldown({
        watchedAt: latestWatched?.watched_at,
        cooldownDays: settings.resuggestion_cooldown_days,
      });

      if (!cooldown.allowed) {
        return NextResponse.json({ error: cooldown.error }, { status: 400 });
      }
    }

    const movie = await getTmdbMovieDetails(parsed.data.tmdbId);

    const { data, error } = await supabase
      .from("suggestions")
      .insert({
        tmdb_id: movie.tmdbId,
        title: movie.title,
        release_year: movie.releaseYear,
        genres: movie.genres,
        overview: movie.overview,
        poster_path: movie.posterPath,
        status: "active",
        suggested_by: profile.id,
      })
      .select("*")
      .single<Suggestion>();

    if (error || !data) {
      const mapped = mapSuggestionInsertError(error ?? {});
      return NextResponse.json(
        { error: mapped.error },
        { status: mapped.status }
      );
    }

    const suggestion: SuggestionWithMeta = {
      ...data,
      upvoteCount: 0,
      hasUpvoted: false,
      submitter: {
        id: profile.id,
        username: profile.username,
        avatar_url: profile.avatar_url,
      },
    };

    return NextResponse.json({ suggestion }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    if (error instanceof TmdbError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Failed to submit movie suggestion." },
      { status: 500 }
    );
  }
}
