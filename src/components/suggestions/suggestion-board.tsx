"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, Film, Flame, Plus, Search } from "lucide-react";
import { SuggestionCard } from "@/components/suggestions/suggestion-card";
import { TmdbSearchDialog } from "@/components/suggestions/tmdb-search-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  checkSuggestionQuota,
  sortSuggestions,
  type SuggestionBoardTab,
  type SuggestionSortOption,
  type SuggestionWithMeta,
} from "@/lib/suggestions/rules";
import type { UserRole } from "@/types/database";

interface SuggestionBoardProps {
  initialSuggestions: SuggestionWithMeta[];
  activeTab: SuggestionBoardTab;
  sortBy: SuggestionSortOption;
  currentUserId: string | null;
  currentUserRole: UserRole | null;
  currentUserBanned?: boolean;
  userActiveSuggestionCount?: number;
  maxActiveSuggestionsPerUser?: number | null;
  exemptStaffFromSuggestionLimit?: boolean;
}

export function SuggestionBoard({
  initialSuggestions,
  activeTab,
  sortBy,
  currentUserId,
  currentUserRole,
  currentUserBanned = false,
  userActiveSuggestionCount = 0,
  maxActiveSuggestionsPerUser = null,
  exemptStaffFromSuggestionLimit = true,
}: SuggestionBoardProps) {
  const router = useRouter();
  const [suggestions, setSuggestions] =
    useState<SuggestionWithMeta[]>(initialSuggestions);
  const [prevInitial, setPrevInitial] = useState(initialSuggestions);
  const [activeCountUsed, setActiveCountUsed] = useState(
    userActiveSuggestionCount
  );
  const [prevActiveCount, setPrevActiveCount] = useState(
    userActiveSuggestionCount
  );
  const [filterText, setFilterText] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (prevInitial !== initialSuggestions) {
    setPrevInitial(initialSuggestions);
    setSuggestions(initialSuggestions);
  }

  if (prevActiveCount !== userActiveSuggestionCount) {
    setPrevActiveCount(userActiveSuggestionCount);
    setActiveCountUsed(userActiveSuggestionCount);
  }

  const quota = useMemo(() => {
    if (!currentUserId || !currentUserRole) {
      return null;
    }
    return checkSuggestionQuota({
      activeCount: activeCountUsed,
      maxActiveSuggestionsPerUser,
      exemptStaffFromSuggestionLimit,
      actorRole: currentUserRole,
    });
  }, [
    currentUserId,
    currentUserRole,
    activeCountUsed,
    maxActiveSuggestionsPerUser,
    exemptStaffFromSuggestionLimit,
  ]);

  const displayedSuggestions = useMemo(() => {
    const query = filterText.trim().toLowerCase();
    const filtered = query
      ? suggestions.filter(
          (item) =>
            item.title.toLowerCase().includes(query) ||
            item.genres.some((genre) => genre.toLowerCase().includes(query))
        )
      : suggestions;

    return sortSuggestions(filtered, sortBy);
  }, [suggestions, filterText, sortBy]);

  function navigateBoard(
    nextTab: SuggestionBoardTab,
    nextSort: SuggestionSortOption
  ) {
    router.push(`/?tab=${nextTab}&sort=${nextSort}`);
  }

  function handleSuggestionCreated(created: SuggestionWithMeta) {
    setActiveCountUsed((prev) => prev + 1);
    if (activeTab === "active") {
      setSuggestions((prev) => [created, ...prev]);
    } else {
      navigateBoard("active", "recent");
    }
    router.refresh();
  }

  async function handleToggleUpvote(suggestionId: string, nextUpvoted: boolean) {
    setError(null);
    const previous = suggestions;

    setSuggestions((prev) =>
      prev.map((item) =>
        item.id === suggestionId
          ? {
              ...item,
              hasUpvoted: nextUpvoted,
              upvoteCount: Math.max(0, item.upvoteCount + (nextUpvoted ? 1 : -1)),
            }
          : item
      )
    );

    try {
      const response = await fetch(`/api/suggestions/${suggestionId}/upvote`, {
        method: nextUpvoted ? "POST" : "DELETE",
      });
      const payload = (await response.json()) as {
        upvoted?: boolean;
        upvoteCount?: number;
        error?: string;
      };

      if (!response.ok || typeof payload.upvoteCount !== "number") {
        setSuggestions(previous);
        setError(payload.error ?? "Failed to update upvote.");
        return;
      }

      setSuggestions((prev) =>
        prev.map((item) =>
          item.id === suggestionId
            ? {
                ...item,
                hasUpvoted: Boolean(payload.upvoted),
                upvoteCount: payload.upvoteCount!,
              }
            : item
        )
      );
    } catch {
      setSuggestions(previous);
      setError("Network error while updating upvote.");
    }
  }

  async function handleArchive(suggestionId: string) {
    setError(null);
    const target = suggestions.find((item) => item.id === suggestionId);

    try {
      const response = await fetch(`/api/suggestions/${suggestionId}`, {
        method: "DELETE",
      });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        setError(payload.error ?? "Could not remove suggestion.");
        return;
      }

      if (target && target.suggested_by === currentUserId) {
        setActiveCountUsed((prev) => Math.max(0, prev - 1));
      }
      setSuggestions((prev) => prev.filter((item) => item.id !== suggestionId));
      router.refresh();
    } catch {
      setError("Network error while removing suggestion.");
    }
  }

  const canSuggest = Boolean(
    currentUserId && !currentUserBanned && (quota?.allowed ?? true)
  );

  return (
    <div className="space-y-5">
      {currentUserBanned && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          Your account has been suspended by an admin. You can still view the
          board and poll results, but submitting suggestions, upvoting, and
          voting are disabled.
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-card p-1">
            <Button
              type="button"
              size="sm"
              variant={activeTab === "active" ? "secondary" : "ghost"}
              onClick={() => navigateBoard("active", sortBy)}
            >
              Active Suggestions
            </Button>
            <Button
              type="button"
              size="sm"
              variant={activeTab === "watched" ? "secondary" : "ghost"}
              onClick={() => navigateBoard("watched", sortBy)}
            >
              Watched History
            </Button>
          </div>

          <div className="inline-flex rounded-lg border border-border bg-card p-1">
            <Button
              type="button"
              size="sm"
              variant={sortBy === "popular" ? "secondary" : "ghost"}
              onClick={() => navigateBoard(activeTab, "popular")}
            >
              <Flame className="h-3.5 w-3.5" />
              Popular
            </Button>
            <Button
              type="button"
              size="sm"
              variant={sortBy === "recent" ? "secondary" : "ghost"}
              onClick={() => navigateBoard(activeTab, "recent")}
            >
              <Clock className="h-3.5 w-3.5" />
              Newest
            </Button>
          </div>

          {quota && quota.limit !== null && !currentUserBanned && (
            <Badge
              variant={quota.allowed ? "outline" : "default"}
              className="h-7 px-2.5"
            >
              Suggestions: {quota.used}/{quota.limit}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={filterText}
              onChange={(event) => setFilterText(event.target.value)}
              placeholder="Filter title or genre..."
              className="pl-8"
            />
          </div>

          {currentUserId ? (
            <Button
              type="button"
              disabled={!canSuggest}
              title={
                currentUserBanned
                  ? "Account suspended"
                  : quota && !quota.allowed
                    ? quota.error
                    : "Search TMDB and suggest a movie"
              }
              onClick={() => setDialogOpen(true)}
            >
              <Plus className="h-4 w-4" />
              Suggest Movie
            </Button>
          ) : (
            <Link href="/login">
              <Button>Sign in to Suggest</Button>
            </Link>
          )}
        </div>
      </div>

      {quota && !quota.allowed && !currentUserBanned && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          {quota.error} Remove one of your active suggestions or wait for a win
          to free up a slot.
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {displayedSuggestions.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/40 px-6 py-14 text-center">
          <Film className="mb-3 h-8 w-8 text-muted-foreground" />
          <h2 className="text-base font-semibold">
            {filterText.trim()
              ? "No suggestions match your filter"
              : activeTab === "active"
                ? "No active movie suggestions yet"
                : "No watched movies recorded yet"}
          </h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            {filterText.trim()
              ? "Try clearing your search filter."
              : activeTab === "active"
                ? "Kick off the next movie night by searching TMDB and suggesting a film."
                : "Movies that win a community poll will appear here automatically."}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {displayedSuggestions.map((suggestion) => (
            <SuggestionCard
              key={suggestion.id}
              suggestion={suggestion}
              currentUserId={currentUserId}
              currentUserRole={currentUserRole}
              currentUserBanned={currentUserBanned}
              onToggleUpvote={handleToggleUpvote}
              onArchive={handleArchive}
            />
          ))}
        </div>
      )}

      <TmdbSearchDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSuggestionCreated={handleSuggestionCreated}
      />
    </div>
  );
}
