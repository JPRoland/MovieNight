import Link from "next/link";
import { Plus, ShieldCheck, Vote } from "lucide-react";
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
import { hasHostAccess, isAdmin } from "@/lib/auth/roles";
import { getCurrentSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/env";
import { getCommunitySettings } from "@/lib/settings/service";
import {
  parseSuggestionSort,
  parseSuggestionTab,
} from "@/lib/suggestions/rules";
import { listSuggestions } from "@/lib/suggestions/service";
import { createClient } from "@/lib/supabase/server";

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
  const [{ profile }, settings] = await Promise.all([
    getCurrentSession(),
    getCommunitySettings(),
  ]);

  const suggestions = await listSuggestions({
    status: activeTab,
    sortBy,
    currentUserId: profile?.id ?? null,
  });

  let userActiveSuggestionCount = 0;
  if (profile && supabaseReady) {
    if (activeTab === "active") {
      userActiveSuggestionCount = suggestions.filter(
        (item) => item.suggested_by === profile.id
      ).length;
    } else {
      const supabase = await createClient();
      const { count } = await supabase
        .from("suggestions")
        .select("id", { count: "exact", head: true })
        .eq("suggested_by", profile.id)
        .eq("status", "active");
      userActiveSuggestionCount = count ?? 0;
    }
  }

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
          {isAdmin(profile?.role) && (
            <Link href="/admin">
              <Button variant="secondary">
                <ShieldCheck className="h-4 w-4" />
                Admin Console
              </Button>
            </Link>
          )}

          {hasHostAccess(profile?.role) && !profile?.is_banned && (
            <Link href="/polls/new">
              <Button variant="secondary">
                <Plus className="h-4 w-4" />
                New Poll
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
        currentUserBanned={profile?.is_banned ?? false}
        userActiveSuggestionCount={userActiveSuggestionCount}
        maxActiveSuggestionsPerUser={settings.max_active_suggestions_per_user}
        exemptStaffFromSuggestionLimit={
          settings.exempt_staff_from_suggestion_limit
        }
      />
    </div>
  );
}
