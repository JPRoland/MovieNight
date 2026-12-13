import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { searchTmdbMovies, TmdbError } from "@/lib/tmdb/client";

const querySchema = z.object({
  q: z
    .string()
    .trim()
    .min(1, "Enter a movie title to search.")
    .max(100, "Search query is too long."),
});

export async function GET(request: NextRequest) {
  try {
    await requireAuth();

    const { searchParams } = new URL(request.url);
    const parsed = querySchema.safeParse({
      q: searchParams.get("q") ?? "",
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid search query." },
        { status: 400 }
      );
    }

    const movies = await searchTmdbMovies(parsed.data.q);

    if (movies.length === 0) {
      return NextResponse.json({ results: [] });
    }

    const supabase = await createClient();
    const tmdbIds = movies.map((movie) => movie.tmdbId);
    const { data: activeSuggestions } = await supabase
      .from("suggestions")
      .select("tmdb_id")
      .eq("status", "active")
      .in("tmdb_id", tmdbIds);

    const activeTmdbSet = new Set(
      (activeSuggestions ?? []).map((row) => row.tmdb_id as number)
    );

    const results = movies.map((movie) => ({
      ...movie,
      alreadyActive: activeTmdbSet.has(movie.tmdbId),
    }));

    return NextResponse.json({ results });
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
      { error: "Failed to search TMDB." },
      { status: 500 }
    );
  }
}
