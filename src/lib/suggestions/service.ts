import { isSupabaseConfigured } from "@/lib/env";
import {
  sortSuggestions,
  type SuggestionBoardTab,
  type SuggestionSortOption,
  type SuggestionSubmitter,
  type SuggestionWithMeta,
} from "@/lib/suggestions/rules";
import { createClient } from "@/lib/supabase/server";
import type { Suggestion } from "@/types/database";

interface RawSuggestionRow extends Suggestion {
  submitter: SuggestionSubmitter | SuggestionSubmitter[] | null;
  suggestion_upvotes: Array<{ user_id: string }> | null;
}

export function hydrateSuggestionRow(
  row: RawSuggestionRow,
  currentUserId: string | null
): SuggestionWithMeta {
  const submitter = Array.isArray(row.submitter)
    ? row.submitter[0] ?? null
    : row.submitter ?? null;
  const upvotes = row.suggestion_upvotes ?? [];

  return {
    id: row.id,
    tmdb_id: row.tmdb_id,
    title: row.title,
    release_year: row.release_year,
    genres: row.genres ?? [],
    overview: row.overview ?? "",
    poster_path: row.poster_path,
    status: row.status,
    suggested_by: row.suggested_by,
    watched_at: row.watched_at,
    created_at: row.created_at,
    upvoteCount: upvotes.length,
    hasUpvoted: Boolean(
      currentUserId && upvotes.some((upvote) => upvote.user_id === currentUserId)
    ),
    submitter,
  };
}

export async function listSuggestions(options: {
  status: SuggestionBoardTab;
  sortBy: SuggestionSortOption;
  currentUserId: string | null;
}): Promise<SuggestionWithMeta[]> {
  if (!isSupabaseConfigured()) {
    return [];
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("suggestions")
    .select(
      `
      id,
      tmdb_id,
      title,
      release_year,
      genres,
      overview,
      poster_path,
      status,
      suggested_by,
      watched_at,
      created_at,
      submitter:profiles!suggestions_suggested_by_fkey (
        id,
        username,
        avatar_url
      ),
      suggestion_upvotes (
        user_id
      )
    `
    )
    .eq("status", options.status);

  if (error || !data) {
    return [];
  }

  const hydrated = (data as unknown as RawSuggestionRow[]).map((row) =>
    hydrateSuggestionRow(row, options.currentUserId)
  );

  return sortSuggestions(hydrated, options.sortBy);
}
