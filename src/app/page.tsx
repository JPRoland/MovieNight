import Link from "next/link";
import { Shield, Vote } from "lucide-react";
import { RoleBadge } from "@/components/layout/role-badge";
import { SuggestionBoard } from "@/components/suggestions/suggestion-board";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getCurrentSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/env";
import {
  parseSuggestionSort,
  parseSuggestionTab,
} from "@/lib/suggestions/rules";
import { listSuggestions } from "@/lib/suggestions/service";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; sort?: string }>;
}) {
  const params = await searchParams;
  const activeTab = parseSuggestionTab(params.tab);
  const sortBy = parseSuggestionSort(params.sort);

  const supabaseReady = isSupabaseConfigured();
  const { profile } = await getCurrentSession();
  const suggestions = await listSuggestions({
    status: activeTab,
    sortBy,
    currentUserId: profile?.id ?? null,
  });

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Badge variant="default">Weekly Movie Night</Badge>
            {profile && <RoleBadge role={profile.role} />}
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Community Movie Board
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
            Suggest films from TMDB, upvote community picks, and vote on polls
            for the next watch party.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {profile?.role === "host" && (
            <Link href="/host/members">
              <Button variant="secondary">
                <Shield className="h-4 w-4" />
                Manage Members
              </Button>
            </Link>
          )}

          <Link href="/polls">
            <Button variant="outline">
              <Vote className="h-4 w-4" />
              View Polls
            </Button>
          </Link>
        </div>
      </section>

      {!supabaseReady && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardHeader>
            <CardTitle className="text-amber-300">
              Environment Setup Needed
            </CardTitle>
            <CardDescription>
              Copy <code className="font-mono text-xs">.env.example</code> to{" "}
              <code className="font-mono text-xs">.env.local</code>, apply{" "}
              <code className="font-mono text-xs">
                supabase/migrations/0001_initial_schema.sql
              </code>{" "}
              in your Supabase SQL editor, and configure Discord OAuth +{" "}
              <code className="font-mono text-xs">TMDB_API_READ_TOKEN</code>.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      <SuggestionBoard
        initialSuggestions={suggestions}
        activeTab={activeTab}
        sortBy={sortBy}
        currentUserId={profile?.id ?? null}
        currentUserRole={profile?.role ?? null}
      />
    </div>
  );
}
