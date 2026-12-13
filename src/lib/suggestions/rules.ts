import type { Profile, Suggestion } from "@/types/database";

export type SuggestionSortOption = "popular" | "recent";
export type SuggestionBoardTab = "active" | "watched";

export interface SuggestionSubmitter {
  id: string;
  username: string;
  avatar_url: string | null;
}

export interface SuggestionWithMeta extends Suggestion {
  upvoteCount: number;
  hasUpvoted: boolean;
  submitter: SuggestionSubmitter | null;
}

export function parseSuggestionSort(
  raw: string | undefined | null
): SuggestionSortOption {
  return raw === "recent" ? "recent" : "popular";
}

export function parseSuggestionTab(
  raw: string | undefined | null
): SuggestionBoardTab {
  return raw === "watched" ? "watched" : "active";
}

export function sortSuggestions(
  items: readonly SuggestionWithMeta[],
  sortBy: SuggestionSortOption
): SuggestionWithMeta[] {
  return [...items].sort((a, b) => {
    if (sortBy === "popular") {
      if (b.upvoteCount !== a.upvoteCount) {
        return b.upvoteCount - a.upvoteCount;
      }
    }

    const timeDiff =
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    if (timeDiff !== 0) {
      return timeDiff;
    }

    if (b.upvoteCount !== a.upvoteCount) {
      return b.upvoteCount - a.upvoteCount;
    }

    return a.id.localeCompare(b.id);
  });
}

export type ArchivePermissionResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

export function canArchiveSuggestion(
  suggestion: Pick<Suggestion, "suggested_by" | "status">,
  actor: Pick<Profile, "id" | "role">
): ArchivePermissionResult {
  if (suggestion.status !== "active") {
    return {
      ok: false,
      status: 400,
      error: "Only active suggestions can be removed from the board.",
    };
  }

  if (suggestion.suggested_by !== actor.id && actor.role !== "host") {
    return {
      ok: false,
      status: 403,
      error: "Only the submitter or a host can remove this suggestion.",
    };
  }

  return { ok: true };
}

export function mapSuggestionInsertError(error: {
  code?: string;
  message?: string;
}): { status: number; error: string } {
  if (error.code === "23505") {
    return {
      status: 409,
      error: "This movie is already on the active suggestion board.",
    };
  }

  return {
    status: 500,
    error: "Failed to save movie suggestion.",
  };
}
