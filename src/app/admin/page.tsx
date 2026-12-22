import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AdminConsole } from "@/components/admin/admin-console";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isAdmin } from "@/lib/auth/roles";
import { getCurrentSession } from "@/lib/auth/session";
import { getCommunitySettings, listAdminAuditLogs } from "@/lib/settings/service";
import { createClient } from "@/lib/supabase/server";
import type { Profile, Suggestion } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const { user, profile } = await getCurrentSession();

  if (!user || !profile) {
    redirect("/login?next=/admin");
  }

  if (!isAdmin(profile.role) || profile.is_banned) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-rose-400">
            <ShieldAlert className="h-5 w-5" />
            Admin Access Required
          </CardTitle>
          <CardDescription>
            Only active community admins can manage roles, community guardrails,
            and moderation controls.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/">
            <Button variant="outline">Return to Board</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const supabase = await createClient();

  const [
    { data: members },
    settings,
    { data: restorable },
    { count: activeCount },
    auditLogs,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("*")
      .order("role", { ascending: true })
      .order("username", { ascending: true })
      .returns<Profile[]>(),
    getCommunitySettings(),
    supabase
      .from("suggestions")
      .select("*")
      .in("status", ["archived", "watched"])
      .order("created_at", { ascending: false })
      .limit(30)
      .returns<Suggestion[]>(),
    supabase
      .from("suggestions")
      .select("id", { count: "exact", head: true })
      .eq("status", "active"),
    listAdminAuditLogs(40),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Admin Console</h1>
          <p className="text-sm text-muted-foreground">
            Manage community roles and suspensions, configure suggestion and
            poll limits, moderate the board, and inspect audit logs.
          </p>
        </div>
        <Link href="/">
          <Button variant="outline">Back to Board</Button>
        </Link>
      </div>

      <AdminConsole
        currentUserId={profile.id}
        initialMembers={members ?? []}
        initialSettings={settings}
        initialRestorableSuggestions={restorable ?? []}
        activeSuggestionCount={activeCount ?? 0}
        initialAuditLogs={auditLogs}
      />
    </div>
  );
}
