import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { PollBuilder } from "@/components/polls/poll-builder";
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
import { getPollDetails } from "@/lib/polls/service";
import { getCommunitySettings } from "@/lib/settings/service";
import { listSuggestions } from "@/lib/suggestions/service";

export const dynamic = "force-dynamic";

export default async function NewPollPage({
  searchParams,
}: {
  searchParams: Promise<{ draft?: string }>;
}) {
  const { user, profile } = await getCurrentSession();
  const params = await searchParams;

  if (!user || !profile) {
    redirect("/login?next=/polls/new");
  }

  if (!hasHostAccess(profile.role) || profile.is_banned) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-rose-400">
            <ShieldAlert className="h-5 w-5" />
            Host Access Required
          </CardTitle>
          <CardDescription>
            {profile.is_banned
              ? "Your account is currently suspended."
              : "Only community hosts and admins can create and publish movie night polls."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/polls">
            <Button variant="outline">Back to Polls</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const [activeSuggestions, settings] = await Promise.all([
    listSuggestions({
      status: "active",
      sortBy: "popular",
      currentUserId: profile.id,
    }),
    getCommunitySettings(),
  ]);

  let initialDraft: {
    id: string;
    title: string;
    theme: string | null;
    closesAt: string | null;
    options: Array<{
      suggestionId: string | null;
      tmdbId: number;
      title: string;
      releaseYear: number | null;
      genres: string[];
      overview: string;
      posterPath: string | null;
    }>;
  } | null = null;

  if (params.draft) {
    const draftDetails = await getPollDetails(params.draft, profile.id);
    if (draftDetails && draftDetails.poll.status === "draft") {
      initialDraft = {
        id: draftDetails.poll.id,
        title: draftDetails.poll.title,
        theme: draftDetails.poll.theme,
        closesAt: draftDetails.poll.closes_at,
        options: draftDetails.options.map((opt) => ({
          suggestionId: opt.suggestion_id,
          tmdbId: opt.tmdb_id,
          title: opt.title,
          releaseYear: opt.release_year,
          genres: opt.genres,
          overview: opt.overview,
          posterPath: opt.poster_path,
        })),
      };
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {initialDraft ? "Edit Draft Poll" : "Create Movie Poll"}
          </h1>
          <p className="text-sm text-muted-foreground">
            Select {settings.min_poll_options}–{settings.max_poll_options}{" "}
            movies from active suggestions, set a voting deadline, and publish a
            shareable poll link.
          </p>
        </div>

        <Link href="/polls">
          <Button variant="outline">Back to Polls</Button>
        </Link>
      </div>

      <PollBuilder
        activeSuggestions={activeSuggestions}
        initialDraft={initialDraft}
        settings={settings}
      />
    </div>
  );
}
