import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PollVotingView } from "@/components/polls/poll-voting-view";
import { Button } from "@/components/ui/button";
import { hasHostAccess } from "@/lib/auth/roles";
import { getCurrentSession } from "@/lib/auth/session";
import { getPollDetails } from "@/lib/polls/service";

export const dynamic = "force-dynamic";

export default async function PollDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(id)) {
    notFound();
  }

  const { profile } = await getCurrentSession();
  const details = await getPollDetails(id, profile?.id ?? null);

  if (!details) {
    notFound();
  }

  if (details.poll.status === "draft" && !hasHostAccess(profile?.role)) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href="/polls">
          <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
            <ArrowLeft className="h-4 w-4" />
            All Polls
          </Button>
        </Link>
      </div>

      <PollVotingView
        initialDetails={details}
        currentUserId={profile?.id ?? null}
        currentUserRole={profile?.role ?? null}
        currentUserBanned={profile?.is_banned ?? false}
      />
    </div>
  );
}
