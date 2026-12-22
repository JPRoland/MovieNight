import { hasHostAccess, isAdmin } from "@/lib/auth/roles";
import type { Profile, Suggestion, UserRole } from "@/types/database";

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

export type PermissionCheckResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

export function canArchiveSuggestion(
  suggestion: Pick<Suggestion, "suggested_by" | "status">,
  actor: Pick<Profile, "id" | "role">
): PermissionCheckResult {
  if (suggestion.status !== "active") {
    return {
      ok: false,
      status: 400,
      error: "Only active suggestions can be removed from the board.",
    };
  }

  if (suggestion.suggested_by !== actor.id && !hasHostAccess(actor.role)) {
    return {
      ok: false,
      status: 403,
      error: "Only the submitter, a host, or an admin can remove this suggestion.",
    };
  }

  return { ok: true };
}

export function canRestoreSuggestion(
  suggestion: Pick<Suggestion, "status">,
  actor: Pick<Profile, "role">
): PermissionCheckResult {
  if (!isAdmin(actor.role)) {
    return {
      ok: false,
      status: 403,
      error: "Only admins can restore suggestions to the active board.",
    };
  }

  if (suggestion.status === "active") {
    return {
      ok: false,
      status: 400,
      error: "This suggestion is already active.",
    };
  }

  return { ok: true };
}

export interface SuggestionQuotaCheck {
  allowed: boolean;
  exempt: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
  error?: string;
}

export function checkSuggestionQuota(params: {
  activeCount: number;
  maxActiveSuggestionsPerUser: number | null;
  exemptStaffFromSuggestionLimit: boolean;
  actorRole: UserRole;
}): SuggestionQuotaCheck {
  const limit = params.maxActiveSuggestionsPerUser;
  const isExempt =
    params.exemptStaffFromSuggestionLimit && hasHostAccess(params.actorRole);

  if (limit === null || isExempt) {
    return {
      allowed: true,
      exempt: isExempt && limit !== null,
      limit: isExempt ? null : limit,
      used: params.activeCount,
      remaining: null,
    };
  }

  const remaining = Math.max(0, limit - params.activeCount);
  if (params.activeCount >= limit) {
    return {
      allowed: false,
      exempt: false,
      limit,
      used: params.activeCount,
      remaining: 0,
      error: `You have reached the limit of ${limit} active suggestion${limit === 1 ? "" : "s"}.`,
    };
  }

  return {
    allowed: true,
    exempt: false,
    limit,
    used: params.activeCount,
    remaining,
  };
}

export function checkResuggestionCooldown(params: {
  watchedAt: string | null | undefined;
  cooldownDays: number;
  now?: Date;
}): { allowed: true } | { allowed: false; availableAtIso: string; error: string } {
  if (params.cooldownDays <= 0 || !params.watchedAt) {
    return { allowed: true };
  }

  const watchedMs = new Date(params.watchedAt).getTime();
  if (Number.isNaN(watchedMs)) {
    return { allowed: true };
  }

  const nowMs = (params.now ?? new Date()).getTime();
  const cooldownMs = params.cooldownDays * 24 * 60 * 60 * 1000;
  const availableMs = watchedMs + cooldownMs;

  if (availableMs > nowMs) {
    const availableAtIso = new Date(availableMs).toISOString();
    const formatted = new Date(availableMs).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
    return {
      allowed: false,
      availableAtIso,
      error: `This movie won recently and cannot be re-suggested until ${formatted} (${params.cooldownDays}-day cooldown).`,
    };
  }

  return { allowed: true };
}

export function checkUpvoteQuota(params: {
  activeUpvoteCount: number;
  maxActiveUpvotesPerUser: number | null;
}): { allowed: true } | { allowed: false; error: string } {
  const limit = params.maxActiveUpvotesPerUser;
  if (limit === null) {
    return { allowed: true };
  }

  if (params.activeUpvoteCount >= limit) {
    return {
      allowed: false,
      error: `You can only have ${limit} active upvote${limit === 1 ? "" : "s"} at a time. Remove an upvote elsewhere first.`,
    };
  }

  return { allowed: true };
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

  if (error.code === "P0001") {
    return {
      status: 400,
      error:
        error.message ||
        "You have reached the maximum number of active suggestions.",
    };
  }

  if (error.code === "P0002") {
    return {
      status: 400,
      error:
        error.message ||
        "This movie was watched recently and is still on cooldown.",
    };
  }

  return {
    status: 500,
    error: "Failed to save movie suggestion.",
  };
}
