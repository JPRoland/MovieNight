"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Clock,
  Copy,
  Edit,
  Film,
  Loader2,
  Lock,
  RotateCcw,
  Send,
  Trash2,
  Trophy,
  Vote,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { hasHostAccess, isAdmin as isAdminRole } from "@/lib/auth/roles";
import type { PollDetails } from "@/lib/polls/rules";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/types/database";

interface PollVotingViewProps {
  initialDetails: PollDetails;
  currentUserId: string | null;
  currentUserRole: UserRole | null;
  currentUserBanned?: boolean;
}

function formatUtcTimestamp(iso: string | null): string {
  if (!iso) {
    return "No deadline set";
  }
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  });
}

export function PollVotingView({
  initialDetails,
  currentUserId,
  currentUserRole,
  currentUserBanned = false,
}: PollVotingViewProps) {
  const router = useRouter();
  const [details, setDetails] = useState<PollDetails>(initialDetails);
  const [prevInitial, setPrevInitial] = useState(initialDetails);
  const [votingOptionId, setVotingOptionId] = useState<string | null>(null);
  const [isMutatingPoll, setIsMutatingPoll] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [confirmDeletePoll, setConfirmDeletePoll] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (prevInitial !== initialDetails) {
    setPrevInitial(initialDetails);
    setDetails(initialDetails);
  }

  const { poll, options, totalVotes, userVotedOptionId, winners, isTie } =
    details;
  const isHost = hasHostAccess(currentUserRole) && !currentUserBanned;
  const isAdmin = isAdminRole(currentUserRole) && !currentUserBanned;

  async function handleCopyShareLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy URL to clipboard.");
    }
  }

  async function handleVote(optionId: string) {
    if (!currentUserId || poll.status !== "open" || votingOptionId) {
      return;
    }

    setError(null);
    setVotingOptionId(optionId);

    try {
      const response = await fetch(`/api/polls/${poll.id}/vote`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pollOptionId: optionId }),
      });

      const payload = (await response.json()) as {
        details?: PollDetails;
        error?: string;
      };

      if (!response.ok || !payload.details) {
        setError(payload.error ?? "Failed to record vote.");
        router.refresh();
        return;
      }

      setDetails(payload.details);
    } catch {
      setError("Network error while casting vote.");
    } finally {
      setVotingOptionId(null);
    }
  }

  async function handleRetractVote() {
    if (!currentUserId || poll.status !== "open" || votingOptionId) {
      return;
    }

    setError(null);
    setVotingOptionId("retract");

    try {
      const response = await fetch(`/api/polls/${poll.id}/vote`, {
        method: "DELETE",
      });
      const payload = (await response.json()) as {
        details?: PollDetails;
        error?: string;
      };

      if (!response.ok || !payload.details) {
        setError(payload.error ?? "Failed to remove vote.");
        return;
      }

      setDetails(payload.details);
    } catch {
      setError("Network error while removing vote.");
    } finally {
      setVotingOptionId(null);
    }
  }

  async function handlePollAction(action: "publish" | "close" | "reopen") {
    setError(null);
    setIsMutatingPoll(true);

    try {
      const response = await fetch(`/api/polls/${poll.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });

      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? `Failed to ${action} poll.`);
        return;
      }

      setConfirmClose(false);
      router.refresh();
    } catch {
      setError(`Network error while trying to ${action} poll.`);
    } finally {
      setIsMutatingPoll(false);
    }
  }

  async function handleDeletePoll() {
    setError(null);
    setIsMutatingPoll(true);

    try {
      const response = await fetch(`/api/polls/${poll.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const payload = (await response.json()) as { error?: string };
        setError(payload.error ?? "Failed to delete poll.");
        return;
      }

      router.push("/polls");
      router.refresh();
    } catch {
      setError("Network error while deleting poll.");
    } finally {
      setIsMutatingPoll(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {poll.status === "open" && (
                  <Badge variant="success">Open for Voting</Badge>
                )}
                {poll.status === "closed" && (
                  <Badge variant="secondary">Closed</Badge>
                )}
                {poll.status === "draft" && (
                  <Badge variant="outline">Draft (Host Only)</Badge>
                )}
                {poll.theme && <Badge variant="default">{poll.theme}</Badge>}
              </div>

              <CardTitle className="text-2xl font-bold tracking-tight">
                {poll.title}
              </CardTitle>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {poll.status === "closed"
                    ? `Closed: ${formatUtcTimestamp(poll.closed_at ?? poll.closes_at)}`
                    : `Deadline: ${formatUtcTimestamp(poll.closes_at)}`}
                </span>
                <span className="flex items-center gap-1">
                  <Vote className="h-3.5 w-3.5" />
                  {totalVotes} {totalVotes === 1 ? "vote" : "votes"} cast
                </span>
                {details.creator && (
                  <span>Hosted by {details.creator.username}</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {poll.status !== "draft" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopyShareLink}
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copied Link
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Share URL
                    </>
                  )}
                </Button>
              )}

              {isHost && poll.status === "draft" && (
                <>
                  <Link href={`/polls/new?draft=${poll.id}`}>
                    <Button variant="outline" size="sm">
                      <Edit className="h-3.5 w-3.5" />
                      Edit Draft
                    </Button>
                  </Link>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isMutatingPoll}
                    onClick={() => handlePollAction("publish")}
                  >
                    {isMutatingPoll ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Publish
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={isMutatingPoll}
                    onClick={handleDeletePoll}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </Button>
                </>
              )}

              {isHost && poll.status === "open" && (
                confirmClose ? (
                  <>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={isMutatingPoll}
                      onClick={() => handlePollAction("close")}
                    >
                      {isMutatingPoll ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        "Confirm Close"
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isMutatingPoll}
                      onClick={() => setConfirmClose(false)}
                    >
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setConfirmClose(true)}
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Close Poll
                  </Button>
                )
              )}

              {isAdmin && poll.status === "closed" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isMutatingPoll}
                  onClick={() => handlePollAction("reopen")}
                >
                  {isMutatingPoll ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  Reopen Poll
                </Button>
              )}

              {isAdmin && poll.status !== "draft" && (
                confirmDeletePoll ? (
                  <>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={isMutatingPoll}
                      onClick={handleDeletePoll}
                    >
                      Confirm Delete
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isMutatingPoll}
                      onClick={() => setConfirmDeletePoll(false)}
                    >
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:text-rose-400"
                    onClick={() => setConfirmDeletePoll(true)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Poll
                  </Button>
                )
              )}
            </div>
          </div>
        </CardHeader>
      </Card>

      {poll.status === "closed" && (
        <Card className="border-emerald-500/40 bg-emerald-500/10">
          <CardContent className="flex items-center gap-3 p-5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
              <Trophy className="h-5 w-5" />
            </div>
            <div>
              {winners.length > 0 ? (
                <>
                  <p className="text-sm font-semibold text-emerald-200">
                    {isTie ? "Co-Winners (Tie)" : "Movie Night Winner"}
                  </p>
                  <p className="text-base font-bold text-foreground">
                    {winners.map((w) => w.title).join(" & ")}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold text-emerald-200">
                    Poll Closed
                  </p>
                  <p className="text-xs text-muted-foreground">
                    No votes were cast before this poll closed.
                  </p>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {poll.status === "open" && !currentUserId && (
        <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center">
          <p className="text-sm text-muted-foreground">
            Sign in with your Discord account to cast or change your vote.
          </p>
          <Link href={`/login?next=${encodeURIComponent(`/polls/${poll.id}`)}`}>
            <Button size="sm">Sign in with Discord to Vote</Button>
          </Link>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {options.map((option) => {
          const posterUrl = option.poster_path
            ? `https://image.tmdb.org/t/p/w342${option.poster_path}`
            : null;
          const isUserChoice = userVotedOptionId === option.id;
          const isWinner = poll.status === "closed" && option.is_winner;
          const isVotingThis = votingOptionId === option.id;

          return (
            <Card
              key={option.id}
              className={cn(
                "flex overflow-hidden transition-colors",
                isWinner && "border-emerald-500/50 bg-emerald-500/5",
                poll.status === "open" &&
                  isUserChoice &&
                  "border-primary/60 bg-primary/5"
              )}
            >
              <div className="relative aspect-[2/3] w-28 shrink-0 bg-muted">
                {posterUrl ? (
                  <Image
                    src={posterUrl}
                    alt={option.title}
                    fill
                    sizes="112px"
                    className="object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                    <Film className="h-6 w-6" />
                  </div>
                )}
              </div>

              <div className="flex min-w-0 flex-1 flex-col justify-between gap-3 p-4">
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold leading-snug">
                        {option.title}
                        {option.release_year && (
                          <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                            ({option.release_year})
                          </span>
                        )}
                      </h3>
                    </div>

                    {isWinner && (
                      <Badge variant="success" className="shrink-0 gap-1">
                        <Trophy className="h-3 w-3" />
                        {isTie ? "Co-Winner" : "Winner"}
                      </Badge>
                    )}
                  </div>

                  {option.genres.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {option.genres.slice(0, 3).map((genre) => (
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

                  <p className="line-clamp-2 text-xs text-muted-foreground">
                    {option.overview || "No description available."}
                  </p>
                </div>

                <div className="space-y-2.5">
                  {poll.status !== "draft" && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-foreground">
                          {option.voteCount}{" "}
                          {option.voteCount === 1 ? "vote" : "votes"}
                        </span>
                        <span className="text-muted-foreground">
                          {option.votePercentage}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all duration-300",
                            isWinner ? "bg-emerald-400" : "bg-primary"
                          )}
                          style={{ width: `${option.votePercentage}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {poll.status === "open" && currentUserId && !currentUserBanned && (
                    <div className="flex items-center gap-2">
                      {isUserChoice ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            disabled
                            className="flex-1"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Your Vote
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={votingOptionId !== null}
                            onClick={handleRetractVote}
                          >
                            Clear
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={votingOptionId !== null}
                          onClick={() => handleVote(option.id)}
                          className="w-full"
                        >
                          {isVotingThis ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Vote className="h-3.5 w-3.5" />
                          )}
                          {userVotedOptionId ? "Switch Vote" : "Vote"}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
