"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Check, Film, Loader2, Plus, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { SuggestionWithMeta } from "@/lib/suggestions/rules";
import type { TmdbMovieSearchResult } from "@/lib/tmdb/types";

interface SearchResultItem extends TmdbMovieSearchResult {
  alreadyActive: boolean;
}

interface TmdbSearchDialogProps {
  open: boolean;
  onClose: () => void;
  onSuggestionCreated: (suggestion: SuggestionWithMeta) => void;
}

export function TmdbSearchDialog({
  open,
  onClose,
  onSuggestionCreated,
}: TmdbSearchDialogProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [submittingId, setSubmittingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  async function handleSearch(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      return;
    }

    setIsSearching(true);
    setError(null);
    setHasSearched(true);

    try {
      const response = await fetch(
        `/api/tmdb/search?q=${encodeURIComponent(trimmed)}`
      );
      const payload = (await response.json()) as {
        results?: SearchResultItem[];
        error?: string;
      };

      if (!response.ok) {
        setError(payload.error ?? "Failed to search movies.");
        setResults([]);
        return;
      }

      setResults(payload.results ?? []);
    } catch {
      setError("Network error while searching TMDB.");
      setResults([]);
    } finally {
      setIsSearching(false);
    }
  }

  async function handleSuggest(movie: SearchResultItem) {
    setSubmittingId(movie.tmdbId);
    setError(null);

    try {
      const response = await fetch("/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tmdbId: movie.tmdbId }),
      });

      const payload = (await response.json()) as {
        suggestion?: SuggestionWithMeta;
        error?: string;
      };

      if (!response.ok || !payload.suggestion) {
        if (response.status === 409) {
          setResults((prev) =>
            prev.map((item) =>
              item.tmdbId === movie.tmdbId
                ? { ...item, alreadyActive: true }
                : item
            )
          );
        }
        setError(payload.error ?? "Could not submit suggestion.");
        return;
      }

      setResults((prev) =>
        prev.map((item) =>
          item.tmdbId === movie.tmdbId ? { ...item, alreadyActive: true } : item
        )
      );
      onSuggestionCreated(payload.suggestion);
    } catch {
      setError("Network error while submitting suggestion.");
    } finally {
      setSubmittingId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tmdb-search-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 id="tmdb-search-title" className="text-lg font-semibold">
              Suggest a Movie
            </h2>
            <p className="text-xs text-muted-foreground">
              Search TMDB to add a movie to the community suggestion board.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <form
          onSubmit={handleSearch}
          className="flex items-center gap-2 border-b border-border px-5 py-3"
        >
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by movie title (e.g. Spirited Away, Blade Runner)..."
          />
          <Button type="submit" disabled={isSearching || !query.trim()}>
            {isSearching ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            Search
          </Button>
        </form>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-300">
              {error}
            </div>
          )}

          {!hasSearched && (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Enter a movie title above to search TMDB.
            </div>
          )}

          {hasSearched && !isSearching && results.length === 0 && !error && (
            <div className="py-10 text-center text-sm text-muted-foreground">
              No matching movies found on TMDB.
            </div>
          )}

          {results.map((movie) => {
            const posterUrl = movie.posterPath
              ? `https://image.tmdb.org/t/p/w185${movie.posterPath}`
              : null;
            const isSubmitting = submittingId === movie.tmdbId;

            return (
              <div
                key={movie.tmdbId}
                className="flex gap-3.5 rounded-xl border border-border bg-background/60 p-3"
              >
                <div className="relative h-24 w-16 shrink-0 overflow-hidden rounded-md border border-border bg-muted">
                  {posterUrl ? (
                    <Image
                      src={posterUrl}
                      alt={movie.title}
                      fill
                      sizes="64px"
                      className="object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                      <Film className="h-5 w-5" />
                    </div>
                  )}
                </div>

                <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-baseline gap-2">
                      <h3 className="font-semibold text-foreground">
                        {movie.title}
                      </h3>
                      {movie.releaseYear && (
                        <span className="text-xs text-muted-foreground">
                          ({movie.releaseYear})
                        </span>
                      )}
                    </div>

                    {movie.genres.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {movie.genres.slice(0, 4).map((genre) => (
                          <Badge
                            key={genre}
                            variant="secondary"
                            className="px-1.5 py-0 text-[11px]"
                          >
                            {genre}
                          </Badge>
                        ))}
                      </div>
                    )}

                    <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">
                      {movie.overview || "No description available."}
                    </p>
                  </div>

                  <div className="flex justify-end">
                    {movie.alreadyActive ? (
                      <Badge variant="success" className="gap-1">
                        <Check className="h-3 w-3" />
                        Already Active
                      </Badge>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isSubmitting}
                        onClick={() => handleSuggest(movie)}
                      >
                        {isSubmitting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        Suggest
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
