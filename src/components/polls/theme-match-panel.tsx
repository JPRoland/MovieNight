"use client";

import { useMemo, useState } from "react";
import {
  Check,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_THEME_MATCH_THRESHOLD,
  isIncludedWithOverrides,
  resolveCuratedTmdbPool,
  type ThemeCandidateMovie,
  type ThemeMatchResult,
} from "@/lib/ai/theme-types";
import type { SuggestionWithMeta } from "@/lib/suggestions/rules";
import { cn } from "@/lib/utils";

interface ThemeMatchPanelProps {
  activeSuggestions: SuggestionWithMeta[];
  theme: string;
  onThemeChange: (nextTheme: string) => void;
  onApplyPool: (tmdbIds: Set<number>) => void;
  defaultThreshold?: number;
  aiMatchingEnabled?: boolean;
}

export function ThemeMatchPanel({
  activeSuggestions,
  theme,
  onThemeChange,
  onApplyPool,
  defaultThreshold = DEFAULT_THEME_MATCH_THRESHOLD,
  aiMatchingEnabled = true,
}: ThemeMatchPanelProps) {
  const [threshold, setThreshold] = useState<number>(defaultThreshold);
  const [matches, setMatches] = useState<ThemeMatchResult[] | null>(null);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const candidates: ThemeCandidateMovie[] = useMemo(
    () =>
      activeSuggestions.map((item) => ({
        suggestionId: item.id,
        tmdbId: item.tmdb_id,
        title: item.title,
        releaseYear: item.release_year,
        genres: item.genres,
        overview: item.overview,
      })),
    [activeSuggestions]
  );

  const suggestionById = useMemo(
    () => new Map(activeSuggestions.map((item) => [item.id, item] as const)),
    [activeSuggestions]
  );

  function syncPool(
    nextMatches: ThemeMatchResult[],
    nextThreshold: number,
    nextOverrides: Record<string, boolean>
  ) {
    const pool = resolveCuratedTmdbPool({
      candidates,
      matches: nextMatches,
      threshold: nextThreshold,
      overrides: nextOverrides,
    });
    onApplyPool(pool);
  }

  async function handleEvaluate() {
    const trimmed = theme.trim();
    if (trimmed.length < 2) {
      setError("Enter a natural-language theme (at least 2 characters).");
      return;
    }

    setError(null);
    setIsEvaluating(true);

    try {
      const response = await fetch("/api/ai/theme-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          theme: trimmed,
          threshold,
        }),
      });

      const payload = (await response.json()) as {
        matches?: ThemeMatchResult[];
        error?: string;
      };

      if (!response.ok || !payload.matches) {
        setError(payload.error ?? "Failed to evaluate theme.");
        return;
      }

      const freshOverrides: Record<string, boolean> = {};
      setMatches(payload.matches);
      setOverrides(freshOverrides);
      syncPool(payload.matches, threshold, freshOverrides);
    } catch {
      setError("Network error while evaluating theme.");
    } finally {
      setIsEvaluating(false);
    }
  }

  function handleThresholdChange(raw: string) {
    const parsed = Number.parseInt(raw, 10);
    const nextThreshold = Number.isFinite(parsed)
      ? Math.min(100, Math.max(0, parsed))
      : 0;
    setThreshold(nextThreshold);
    if (matches) {
      syncPool(matches, nextThreshold, overrides);
    }
  }

  function handleToggleOverride(suggestionId: string, aiMatch: boolean) {
    if (!matches) {
      return;
    }

    const currentIncluded = isIncludedWithOverrides({
      suggestionId,
      score:
        matches.find((item) => item.suggestionId === suggestionId)?.score ?? 0,
      threshold,
      overrides,
    });

    const nextIncluded = !currentIncluded;
    const nextOverrides = { ...overrides };

    if (nextIncluded === aiMatch) {
      delete nextOverrides[suggestionId];
    } else {
      nextOverrides[suggestionId] = nextIncluded;
    }

    setOverrides(nextOverrides);
    syncPool(matches, threshold, nextOverrides);
  }

  function handleResetOverrides() {
    if (!matches) {
      return;
    }
    const emptyOverrides: Record<string, boolean> = {};
    setOverrides(emptyOverrides);
    syncPool(matches, threshold, emptyOverrides);
  }

  function handleClearEvaluation() {
    setMatches(null);
    setOverrides({});
    setError(null);
    onApplyPool(new Set(activeSuggestions.map((item) => item.tmdb_id)));
  }

  const includedCount = useMemo(() => {
    if (!matches) {
      return 0;
    }
    return matches.filter((match) =>
      isIncludedWithOverrides({
        suggestionId: match.suggestionId,
        score: match.score,
        threshold,
        overrides,
      })
    ).length;
  }, [matches, threshold, overrides]);

  const overrideCount = Object.keys(overrides).length;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              AI Theme Matching
            </CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Score active suggestions against a theme, review explanations, and
              override matches before rolling.
            </p>
          </div>
          {matches && (
            <Badge variant="success">
              {includedCount}/{matches.length} matched
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1">
            <label
              htmlFor="ai-theme-input"
              className="block text-[11px] font-medium text-muted-foreground"
            >
              Natural-Language Theme
            </label>
            <Input
              id="ai-theme-input"
              value={theme}
              disabled={!aiMatchingEnabled}
              onChange={(event) => onThemeChange(event.target.value)}
              placeholder="e.g. Cozy 90s sci-fi, heist thrillers, or rainy-day mysteries"
            />
          </div>

          <div className="w-full space-y-1 sm:w-28">
            <label
              htmlFor="ai-theme-threshold"
              className="block text-[11px] font-medium text-muted-foreground"
            >
              Min Score (0–100)
            </label>
            <Input
              id="ai-theme-threshold"
              type="number"
              min={0}
              max={100}
              disabled={!aiMatchingEnabled}
              value={threshold}
              onChange={(event) => handleThresholdChange(event.target.value)}
            />
          </div>

          <Button
            type="button"
            disabled={
              !aiMatchingEnabled || isEvaluating || activeSuggestions.length === 0
            }
            onClick={handleEvaluate}
          >
            {isEvaluating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Evaluating...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Evaluate Theme
              </>
            )}
          </Button>
        </div>

        {!aiMatchingEnabled && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            AI theme matching is currently disabled in Admin Settings.
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}

        {matches && matches.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                Roll pool synced to {includedCount} movie
                {includedCount === 1 ? "" : "s"}
                {overrideCount > 0 ? ` (${overrideCount} overridden)` : ""}.
              </span>
              <div className="flex items-center gap-2">
                {overrideCount > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={handleResetOverrides}
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Overrides
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={handleClearEvaluation}
                >
                  Use All Suggestions
                </Button>
              </div>
            </div>

            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {matches.map((match) => {
                const suggestion = suggestionById.get(match.suggestionId);
                if (!suggestion) {
                  return null;
                }

                const aiMatches = match.score >= threshold;
                const included = isIncludedWithOverrides({
                  suggestionId: match.suggestionId,
                  score: match.score,
                  threshold,
                  overrides,
                });
                const isOverridden = overrides[match.suggestionId] !== undefined;

                return (
                  <div
                    key={match.suggestionId}
                    className={cn(
                      "flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between",
                      included
                        ? "border-emerald-500/30 bg-emerald-500/5"
                        : "border-border bg-background/40 opacity-80"
                    )}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">
                          {suggestion.title}
                        </span>
                        <Badge
                          variant={
                            match.score >= 75
                              ? "success"
                              : match.score >= threshold
                                ? "default"
                                : "secondary"
                          }
                        >
                          Score: {match.score}/100
                        </Badge>
                        {isOverridden && (
                          <Badge variant="outline" className="text-[11px]">
                            Overridden
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {match.explanation}
                      </p>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant={included ? "secondary" : "outline"}
                      className="h-7 shrink-0 px-2.5 text-xs"
                      onClick={() =>
                        handleToggleOverride(match.suggestionId, aiMatches)
                      }
                    >
                      {included ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Included
                        </>
                      ) : (
                        <>
                          <X className="h-3.5 w-3.5 text-muted-foreground" />
                          Excluded
                        </>
                      )}
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
