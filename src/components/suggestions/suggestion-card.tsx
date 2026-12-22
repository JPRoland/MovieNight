"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowBigUp, CheckCircle2, Film, Loader2, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { hasHostAccess } from "@/lib/auth/roles";
import type { SuggestionWithMeta } from "@/lib/suggestions/rules";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/types/database";

interface SuggestionCardProps {
  suggestion: SuggestionWithMeta;
  currentUserId: string | null;
  currentUserRole: UserRole | null;
  currentUserBanned?: boolean;
  onToggleUpvote: (suggestionId: string, nextUpvoted: boolean) => Promise<void>;
  onArchive: (suggestionId: string) => Promise<void>;
}

function formatUtcDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function SuggestionCard({
  suggestion,
  currentUserId,
  currentUserRole,
  currentUserBanned = false,
  onToggleUpvote,
  onArchive,
}: SuggestionCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);

  const posterUrl = suggestion.poster_path
    ? `https://image.tmdb.org/t/p/w342${suggestion.poster_path}`
    : null;

  const canRemove =
    suggestion.status === "active" &&
    !currentUserBanned &&
    Boolean(
      currentUserId &&
        (currentUserId === suggestion.suggested_by ||
          hasHostAccess(currentUserRole))
    );

  const hasLongOverview = suggestion.overview.length > 150;

  async function handleUpvoteClick() {
    if (
      !currentUserId ||
      currentUserBanned ||
      suggestion.status !== "active" ||
      isToggling
    ) {
      return;
    }
    setIsToggling(true);
    try {
      await onToggleUpvote(suggestion.id, !suggestion.hasUpvoted);
    } finally {
      setIsToggling(false);
    }
  }

  async function handleArchiveConfirm() {
    if (isArchiving) {
      return;
    }
    setIsArchiving(true);
    try {
      await onArchive(suggestion.id);
    } finally {
      setIsArchiving(false);
      setConfirmArchive(false);
    }
  }

  return (
    <Card className="flex overflow-hidden">
      <div className="relative aspect-[2/3] w-28 shrink-0 bg-muted sm:w-32">
        {posterUrl ? (
          <Image
            src={posterUrl}
            alt={suggestion.title}
            fill
            sizes="(max-width: 640px) 112px, 128px"
            className="object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-muted-foreground">
            <Film className="h-6 w-6" />
            <span>No Poster</span>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-between p-4">
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h3 className="text-base font-semibold leading-snug text-foreground">
                  {suggestion.title}
                </h3>
                {suggestion.release_year && (
                  <span className="text-xs text-muted-foreground">
                    ({suggestion.release_year})
                  </span>
                )}
              </div>

              {suggestion.genres.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {suggestion.genres.slice(0, 4).map((genre) => (
                    <Badge
                      key={genre}
                      variant="secondary"
                      className="px-2 py-0 text-[11px]"
                    >
                      {genre}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {suggestion.status === "active" ? (
              currentUserId ? (
                <Button
                  type="button"
                  variant={suggestion.hasUpvoted ? "default" : "outline"}
                  size="sm"
                  disabled={isToggling}
                  onClick={handleUpvoteClick}
                  aria-pressed={suggestion.hasUpvoted}
                  className={cn(
                    "shrink-0 gap-1 px-2.5",
                    suggestion.hasUpvoted && "ring-1 ring-primary/50"
                  )}
                >
                  <ArrowBigUp
                    className={cn(
                      "h-4 w-4",
                      suggestion.hasUpvoted && "fill-current"
                    )}
                  />
                  <span>{suggestion.upvoteCount}</span>
                </Button>
              ) : (
                <Link
                  href="/login"
                  title="Sign in with Discord to upvote"
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <ArrowBigUp className="h-4 w-4" />
                  <span>{suggestion.upvoteCount}</span>
                </Link>
              )
            ) : (
              <Badge variant="success" className="shrink-0 gap-1">
                <CheckCircle2 className="h-3 w-3" />
                Watched
              </Badge>
            )}
          </div>

          <p
            className={cn(
              "text-xs leading-relaxed text-muted-foreground",
              !expanded && "line-clamp-3"
            )}
          >
            {suggestion.overview || "No description available."}
          </p>

          {hasLongOverview && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="text-xs font-medium text-rose-400 hover:underline cursor-pointer"
            >
              {expanded ? "Show less" : "Read more"}
            </button>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            {suggestion.submitter?.avatar_url && (
              <Image
                src={suggestion.submitter.avatar_url}
                alt={suggestion.submitter.username}
                width={18}
                height={18}
                unoptimized
                className="h-4.5 w-4.5 rounded-full object-cover"
              />
            )}
            <span>
              Suggested by{" "}
              <span className="font-medium text-foreground/90">
                {suggestion.submitter?.username ?? "Member"}
              </span>{" "}
              on {formatUtcDate(suggestion.created_at)}
            </span>
          </div>

          {canRemove && (
            <div className="flex items-center gap-1.5">
              {confirmArchive ? (
                <>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    disabled={isArchiving}
                    onClick={handleArchiveConfirm}
                  >
                    {isArchiving ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      "Confirm"
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    disabled={isArchiving}
                    onClick={() => setConfirmArchive(false)}
                  >
                    Cancel
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs text-muted-foreground hover:text-rose-400"
                  onClick={() => setConfirmArchive(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
