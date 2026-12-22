import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { evaluateMoviesAgainstTheme } from "@/lib/ai/theme-matcher";
import {
  DEFAULT_THEME_MATCH_THRESHOLD,
  ThemeMatchError,
  type ThemeCandidateMovie,
} from "@/lib/ai/theme-types";
import { AuthError, requireHost } from "@/lib/auth/session";
import { getCommunitySettings } from "@/lib/settings/service";
import { createClient } from "@/lib/supabase/server";
import type { Suggestion } from "@/types/database";

const themeMatchBodySchema = z.object({
  theme: z
    .string()
    .trim()
    .min(2, "Enter a theme description (at least 2 characters).")
    .max(300, "Theme description is too long."),
  threshold: z
    .number()
    .int()
    .min(0)
    .max(100)
    .default(DEFAULT_THEME_MATCH_THRESHOLD),
});

export async function POST(request: NextRequest) {
  try {
    await requireHost();

    const settings = await getCommunitySettings();
    if (!settings.ai_matching_enabled) {
      return NextResponse.json(
        { error: "AI theme matching is currently disabled by an admin." },
        { status: 403 }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = themeMatchBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid theme request." },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data: activeSuggestions, error: dbError } = await supabase
      .from("suggestions")
      .select("id, tmdb_id, title, release_year, genres, overview")
      .eq("status", "active")
      .returns<
        Array<
          Pick<
            Suggestion,
            "id" | "tmdb_id" | "title" | "release_year" | "genres" | "overview"
          >
        >
      >();

    if (dbError) {
      return NextResponse.json(
        { error: "Failed to load active suggestions." },
        { status: 500 }
      );
    }

    const candidates: ThemeCandidateMovie[] = (activeSuggestions ?? []).map(
      (item) => ({
        suggestionId: item.id,
        tmdbId: item.tmdb_id,
        title: item.title,
        releaseYear: item.release_year,
        genres: item.genres ?? [],
        overview: item.overview ?? "",
      })
    );

    if (candidates.length === 0) {
      return NextResponse.json({
        matches: [],
        threshold: parsed.data.threshold,
      });
    }

    const matches = await evaluateMoviesAgainstTheme({
      theme: parsed.data.theme,
      candidates,
      threshold: parsed.data.threshold,
    });

    return NextResponse.json({
      matches,
      threshold: parsed.data.threshold,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    if (error instanceof ThemeMatchError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error("AI theme evaluation error:", error);
    return NextResponse.json(
      { error: "Failed to evaluate suggestions against the theme." },
      { status: 500 }
    );
  }
}
