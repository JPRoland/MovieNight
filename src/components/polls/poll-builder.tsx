"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  Dices,
  Film,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import { ThemeMatchPanel } from "@/components/polls/theme-match-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { PollOptionInput } from "@/lib/polls/rules";
import {
  calculateSelectionWeight,
  rerollSingleSlot,
  sampleWeightedWithoutReplacement,
} from "@/lib/selection/weighted-random";
import type { SuggestionWithMeta } from "@/lib/suggestions/rules";
import type { CommunitySettings } from "@/types/database";
import { cn } from "@/lib/utils";

interface InitialDraftData {
  id: string;
  title: string;
  theme: string | null;
  closesAt: string | null;
  options: PollOptionInput[];
}

interface PollBuilderProps {
  activeSuggestions: SuggestionWithMeta[];
  initialDraft?: InitialDraftData | null;
  settings: CommunitySettings;
}

function toLocalDatetimeValue(
  isoString: string | null | undefined,
  defaultDurationHours: number
): string {
  const date = isoString
    ? new Date(isoString)
    : new Date(Date.now() + defaultDurationHours * 60 * 60 * 1000);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const offsetMs = date.getTimezoneOffset() * 60 * 1000;
  const local = new Date(date.getTime() - offsetMs);
  return local.toISOString().slice(0, 16);
}

function suggestionToPollOption(
  suggestion: SuggestionWithMeta
): PollOptionInput {
  return {
    suggestionId: suggestion.id,
    tmdbId: suggestion.tmdb_id,
    title: suggestion.title,
    releaseYear: suggestion.release_year,
    genres: suggestion.genres,
    overview: suggestion.overview,
    posterPath: suggestion.poster_path,
  };
}

export function PollBuilder({
  activeSuggestions,
  initialDraft = null,
  settings,
}: PollBuilderProps) {
  const router = useRouter();
  const minOptions = settings.min_poll_options;
  const maxOptions = settings.max_poll_options;
  const [title, setTitle] = useState(initialDraft?.title ?? "");
  const [theme, setTheme] = useState(initialDraft?.theme ?? "");
  const [closesAtLocal, setClosesAtLocal] = useState(() =>
    toLocalDatetimeValue(
      initialDraft?.closesAt,
      settings.default_poll_duration_hours
    )
  );
  const [selectedOptions, setSelectedOptions] = useState<PollOptionInput[]>(
    initialDraft?.options ?? []
  );
  const [poolTmdbIds, setPoolTmdbIds] = useState<Set<number>>(
    () => new Set(activeSuggestions.map((item) => item.tmdb_id))
  );
  const [sampleSize, setSampleSize] = useState<number>(() =>
    Math.min(maxOptions, Math.max(minOptions, Math.min(5, activeSuggestions.length)))
  );
  const [selectionNotice, setSelectionNotice] = useState<string | null>(null);
  const [filterText, setFilterText] = useState("");
  const [submittingMode, setSubmittingMode] = useState<"draft" | "open" | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const selectedTmdbIds = useMemo(
    () => new Set(selectedOptions.map((option) => option.tmdbId)),
    [selectedOptions]
  );

  const suggestionByTmdbId = useMemo(
    () =>
      new Map(activeSuggestions.map((item) => [item.tmdb_id, item] as const)),
    [activeSuggestions]
  );

  const candidatePool = useMemo(
    () => activeSuggestions.filter((item) => poolTmdbIds.has(item.tmdb_id)),
    [activeSuggestions, poolTmdbIds]
  );

  const filteredSuggestions = useMemo(() => {
    const query = filterText.trim().toLowerCase();
    if (!query) {
      return activeSuggestions;
    }
    return activeSuggestions.filter(
      (item) =>
        item.title.toLowerCase().includes(query) ||
        item.genres.some((genre) => genre.toLowerCase().includes(query))
    );
  }, [activeSuggestions, filterText]);

  const hasAlternativeInPool = useMemo(() => {
    return candidatePool.some((item) => !selectedTmdbIds.has(item.tmdb_id));
  }, [candidatePool, selectedTmdbIds]);

  function togglePoolMembership(tmdbId: number) {
    setPoolTmdbIds((prev) => {
      const next = new Set(prev);
      if (next.has(tmdbId)) {
        next.delete(tmdbId);
      } else {
        next.add(tmdbId);
      }
      return next;
    });
  }

  function handleWeightedGenerate() {
    setError(null);
    setSelectionNotice(null);

    if (candidatePool.length < minOptions) {
      setError(
        `Include at least ${minOptions} movies in the candidate pool to roll.`
      );
      return;
    }

    const clampedSize = Math.min(
      maxOptions,
      Math.max(minOptions, Math.floor(sampleSize) || minOptions)
    );
    const sampled = sampleWeightedWithoutReplacement(
      candidatePool,
      clampedSize,
      (item) => item.upvoteCount
    );

    setSelectedOptions(sampled.map(suggestionToPollOption));

    if (candidatePool.length < clampedSize) {
      setSelectionNotice(
        `Candidate pool has ${candidatePool.length} movies, so all ${candidatePool.length} were selected.`
      );
    }
  }

  function handleRerollSlot(slotIndex: number) {
    setError(null);
    setSelectionNotice(null);

    const currentAsSuggestions: SuggestionWithMeta[] = selectedOptions.map(
      (option) => {
        const matched = suggestionByTmdbId.get(option.tmdbId);
        if (matched) {
          return matched;
        }
        return {
          id: option.suggestionId ?? `snapshot-${option.tmdbId}`,
          tmdb_id: option.tmdbId,
          title: option.title,
          release_year: option.releaseYear,
          genres: option.genres,
          overview: option.overview,
          poster_path: option.posterPath,
          status: "active",
          suggested_by: "",
          watched_at: null,
          created_at: new Date().toISOString(),
          upvoteCount: 0,
          hasUpvoted: false,
          submitter: null,
        };
      }
    );

    const rerolled = rerollSingleSlot({
      pool: candidatePool,
      currentSelection: currentAsSuggestions,
      slotIndex,
      getKey: (item) => item.tmdb_id,
      getUpvotes: (item) => item.upvoteCount,
    });

    setSelectedOptions(rerolled.map(suggestionToPollOption));
  }

  function addSuggestion(suggestion: SuggestionWithMeta) {
    if (
      selectedTmdbIds.has(suggestion.tmdb_id) ||
      selectedOptions.length >= maxOptions
    ) {
      return;
    }
    setSelectedOptions((prev) => [...prev, suggestionToPollOption(suggestion)]);
  }

  function removeOption(tmdbId: number) {
    setSelectedOptions((prev) => prev.filter((item) => item.tmdbId !== tmdbId));
  }

  function moveOption(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= selectedOptions.length) {
      return;
    }
    setSelectedOptions((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  }

  async function handleSubmit(mode: "draft" | "open") {
    setError(null);

    if (!title.trim()) {
      setError("Please enter a poll title.");
      return;
    }

    if (selectedOptions.length < minOptions) {
      setError(`Select at least ${minOptions} movies for the poll.`);
      return;
    }

    let closesAtIso: string | null = null;
    if (closesAtLocal) {
      const parsed = new Date(closesAtLocal);
      if (Number.isNaN(parsed.getTime())) {
        setError("Please provide a valid closing date and time.");
        return;
      }
      closesAtIso = parsed.toISOString();
    } else if (mode === "open") {
      setError("A closing deadline is required before publishing.");
      return;
    }

    setSubmittingMode(mode);

    try {
      if (initialDraft) {
        const response = await fetch(`/api/polls/${initialDraft.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: mode === "open" ? "publish" : "update",
            title: title.trim(),
            theme: theme.trim() || null,
            closesAt: closesAtIso,
            options: selectedOptions,
          }),
        });

        const payload = (await response.json()) as {
          poll?: { id: string };
          error?: string;
        };

        if (!response.ok || !payload.poll) {
          setError(payload.error ?? "Failed to save poll.");
          return;
        }

        router.push(`/polls/${payload.poll.id}`);
        router.refresh();
        return;
      }

      const response = await fetch("/api/polls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          theme: theme.trim() || null,
          status: mode,
          closesAt: closesAtIso,
          options: selectedOptions,
        }),
      });

      const payload = (await response.json()) as {
        poll?: { id: string };
        error?: string;
      };

      if (!response.ok || !payload.poll) {
        setError(payload.error ?? "Failed to create poll.");
        return;
      }

      router.push(`/polls/${payload.poll.id}`);
      router.refresh();
    } catch {
      setError("Network error while saving poll.");
    } finally {
      setSubmittingMode(null);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-5">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Poll Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="poll-title"
                className="text-xs font-medium text-muted-foreground"
              >
                Poll Title *
              </label>
              <Input
                id="poll-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g. Friday Movie Night #14"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="poll-theme"
                className="text-xs font-medium text-muted-foreground"
              >
                Theme (Optional)
              </label>
              <Input
                id="poll-theme"
                value={theme}
                onChange={(event) => setTheme(event.target.value)}
                placeholder="e.g. Rainy-day noir & sci-fi"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="poll-deadline"
                className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
              >
                <Calendar className="h-3.5 w-3.5" />
                Voting Deadline *
              </label>
              <Input
                id="poll-deadline"
                type="datetime-local"
                value={closesAtLocal}
                onChange={(event) => setClosesAtLocal(event.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <CardTitle className="text-base">
              Selected Movies ({selectedOptions.length}/{maxOptions})
            </CardTitle>
            {selectedOptions.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground"
                disabled={candidatePool.length < minOptions}
                onClick={handleWeightedGenerate}
              >
                <Dices className="h-3.5 w-3.5" />
                Reroll All
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            {selectedOptions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                Add movies manually or use the weighted random picker to roll
                candidates.
              </div>
            ) : (
              <div className="space-y-2">
                {selectedOptions.map((option, index) => (
                  <div
                    key={option.tmdbId}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/60 p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {index + 1}. {option.title}
                        {option.releaseYear ? ` (${option.releaseYear})` : ""}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        disabled={!hasAlternativeInPool}
                        title={
                          hasAlternativeInPool
                            ? "Reroll this slot"
                            : "No unselected candidates left in pool"
                        }
                        onClick={() => handleRerollSlot(index)}
                        aria-label="Reroll slot"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        disabled={index === 0}
                        onClick={() => moveOption(index, -1)}
                        aria-label="Move up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        disabled={index === selectedOptions.length - 1}
                        onClick={() => moveOption(index, 1)}
                        aria-label="Move down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-rose-400"
                        onClick={() => removeOption(option.tmdbId)}
                        aria-label="Remove movie"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectionNotice && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                {selectionNotice}
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={submittingMode !== null}
                onClick={() => handleSubmit("draft")}
                className="flex-1"
              >
                {submittingMode === "draft" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Draft
              </Button>
              <Button
                type="button"
                disabled={submittingMode !== null}
                onClick={() => handleSubmit("open")}
                className="flex-1"
              >
                {submittingMode === "open" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Publish Poll
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6 lg:col-span-7">
        <ThemeMatchPanel
          activeSuggestions={activeSuggestions}
          theme={theme}
          onThemeChange={setTheme}
          defaultThreshold={settings.default_ai_threshold}
          aiMatchingEnabled={settings.ai_matching_enabled}
          onApplyPool={(nextPool) => {
            setPoolTmdbIds(nextPool);
            setSelectionNotice(null);
          }}
        />

        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Dices className="h-4 w-4 text-primary" />
                  Weighted Random Picker
                </CardTitle>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Samples without replacement using{" "}
                  <code className="font-mono text-[11px]">
                    weight = 1 + √upvotes
                  </code>
                  .
                </p>
              </div>
              <Badge variant="outline">
                {candidatePool.length} in pool
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="space-y-1">
                <label
                  htmlFor="poll-sample-size"
                  className="block text-[11px] font-medium text-muted-foreground"
                >
                  Movies to Draw ({minOptions}–{maxOptions})
                </label>
                <Input
                  id="poll-sample-size"
                  type="number"
                  min={minOptions}
                  max={maxOptions}
                  value={sampleSize}
                  onChange={(event) =>
                    setSampleSize(
                      Number.parseInt(event.target.value, 10) || minOptions
                    )
                  }
                  className="w-24"
                />
              </div>

              <div className="flex items-center gap-1.5 pt-4">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setPoolTmdbIds(
                      new Set(activeSuggestions.map((item) => item.tmdb_id))
                    )
                  }
                >
                  Include All
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setPoolTmdbIds(new Set())}
                >
                  Clear Pool
                </Button>
              </div>
            </div>

            <Button
              type="button"
              variant="secondary"
              disabled={candidatePool.length < minOptions}
              onClick={handleWeightedGenerate}
            >
              <Dices className="h-4 w-4" />
              {selectedOptions.length > 0
                ? "Reroll Selection"
                : "Generate Weighted Selection"}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base">
                Active Suggestions ({activeSuggestions.length})
              </CardTitle>
              <div className="relative sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={filterText}
                  onChange={(event) => setFilterText(event.target.value)}
                  placeholder="Filter suggestions..."
                  className="pl-8"
                />
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {filteredSuggestions.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                No active suggestions match your filter.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {filteredSuggestions.map((suggestion) => {
                  const isSelected = selectedTmdbIds.has(suggestion.tmdb_id);
                  const inPool = poolTmdbIds.has(suggestion.tmdb_id);
                  const weight = calculateSelectionWeight(
                    suggestion.upvoteCount
                  );
                  const posterUrl = suggestion.poster_path
                    ? `https://image.tmdb.org/t/p/w185${suggestion.poster_path}`
                    : null;

                  return (
                    <div
                      key={suggestion.id}
                      className={cn(
                        "flex gap-3 rounded-xl border p-3 transition-colors",
                        isSelected
                          ? "border-primary/50 bg-primary/5"
                          : "border-border bg-background/50"
                      )}
                    >
                      <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded border border-border bg-muted">
                        {posterUrl ? (
                          <Image
                            src={posterUrl}
                            alt={suggestion.title}
                            fill
                            sizes="56px"
                            className="object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                            <Film className="h-4 w-4" />
                          </div>
                        )}
                      </div>

                      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                        <div>
                          <p className="truncate text-sm font-semibold">
                            {suggestion.title}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                            {suggestion.release_year && (
                              <span>{suggestion.release_year}</span>
                            )}
                            <span>• {suggestion.upvoteCount} upvotes</span>
                            <span>• w={weight.toFixed(2)}</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              togglePoolMembership(suggestion.tmdb_id)
                            }
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
                              inPool
                                ? "bg-secondary text-foreground"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {inPool ? "In Roll Pool" : "Excluded"}
                          </button>

                          {isSelected ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="h-7 px-2.5 text-xs"
                              onClick={() => removeOption(suggestion.tmdb_id)}
                            >
                              <Check className="h-3.5 w-3.5" />
                              Selected
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2.5 text-xs"
                              disabled={selectedOptions.length >= maxOptions}
                              onClick={() => addSuggestion(suggestion)}
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Add
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
