import Link from "next/link";
import { ArrowRight, Clock, Plus, Trophy, Vote } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { hasHostAccess } from "@/lib/auth/roles";
import { getCurrentSession } from "@/lib/auth/session";
import { listPolls } from "@/lib/polls/service";

export const dynamic = "force-dynamic";

function formatUtcDate(iso: string | null): string {
  if (!iso) {
    return "No deadline";
  }
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default async function PollsDirectoryPage() {
  const { profile } = await getCurrentSession();
  const polls = await listPolls({ viewerRole: profile?.role ?? null });
  const isHost = hasHostAccess(profile?.role) && !profile?.is_banned;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Community Polls</h1>
          <p className="text-sm text-muted-foreground">
            Vote on active movie night polls or review past winners.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isHost && (
            <Link href="/polls/new">
              <Button>
                <Plus className="h-4 w-4" />
                Create Poll
              </Button>
            </Link>
          )}
          <Link href="/">
            <Button variant="outline">Back to Board</Button>
          </Link>
        </div>
      </div>

      {polls.length === 0 ? (
        <Card className="border-dashed bg-card/40">
          <CardHeader className="items-center py-12 text-center">
            <Vote className="mb-2 h-8 w-8 text-muted-foreground" />
            <CardTitle className="text-base">No polls created yet</CardTitle>
            <CardDescription>
              {isHost
                ? "Create a manual poll from active community suggestions to start voting."
                : "Check back soon when a host opens the next movie night poll."}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {polls.map((poll) => (
            <Link key={poll.id} href={`/polls/${poll.id}`} className="group">
              <Card className="h-full transition-colors group-hover:border-primary/50">
                <CardHeader className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {poll.status === "open" && (
                        <Badge variant="success">Open</Badge>
                      )}
                      {poll.status === "closed" && (
                        <Badge variant="secondary">Closed</Badge>
                      )}
                      {poll.status === "draft" && (
                        <Badge variant="outline">Draft</Badge>
                      )}
                      {poll.theme && (
                        <Badge variant="default">{poll.theme}</Badge>
                      )}
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </div>

                  <CardTitle className="text-lg">{poll.title}</CardTitle>
                </CardHeader>

                <CardContent className="space-y-2 text-xs text-muted-foreground">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span>{poll.optionCount} movies</span>
                    <span>
                      {poll.totalVotes}{" "}
                      {poll.totalVotes === 1 ? "vote" : "votes"}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {poll.status === "closed"
                        ? `Closed ${formatUtcDate(poll.closed_at ?? poll.closes_at)}`
                        : `Closes ${formatUtcDate(poll.closes_at)}`}
                    </span>
                  </div>

                  {poll.status === "closed" && poll.winnerTitles.length > 0 && (
                    <div className="flex items-center gap-1.5 pt-1 font-medium text-emerald-300">
                      <Trophy className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        Winner: {poll.winnerTitles.join(" & ")}
                      </span>
                    </div>
                  )}
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
