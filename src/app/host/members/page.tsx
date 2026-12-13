import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { MemberRoleTable } from "@/components/host/member-role-table";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getCurrentSession } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function HostMembersPage() {
  const { user, profile } = await getCurrentSession();

  if (!user || !profile) {
    redirect("/login?next=/host/members");
  }

  if (profile.role !== "host") {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-rose-400">
            <ShieldAlert className="h-5 w-5" />
            Host Access Required
          </CardTitle>
          <CardDescription>
            Only community hosts can view and manage member permissions.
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
  const { data: members } = await supabase
    .from("profiles")
    .select("*")
    .order("role", { ascending: true })
    .order("username", { ascending: true })
    .returns<Profile[]>();

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Community Members
          </h1>
          <p className="text-sm text-muted-foreground">
            Promote trusted members to hosts or demote hosts back to members.
            At least one host must remain at all times.
          </p>
        </div>
        <Link href="/">
          <Button variant="outline">Back to Board</Button>
        </Link>
      </div>

      <MemberRoleTable
        initialMembers={members ?? []}
        currentUserId={profile.id}
      />
    </div>
  );
}
