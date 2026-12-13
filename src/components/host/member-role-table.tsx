"use client";

import { useState } from "react";
import Image from "next/image";
import { ArrowDown, ArrowUp, Loader2 } from "lucide-react";
import { RoleBadge } from "@/components/layout/role-badge";
import { Button } from "@/components/ui/button";
import type { Profile, UserRole } from "@/types/database";

interface MemberRoleTableProps {
  initialMembers: Profile[];
  currentUserId: string;
}

export function MemberRoleTable({
  initialMembers,
  currentUserId,
}: MemberRoleTableProps) {
  const [members, setMembers] = useState<Profile[]>(initialMembers);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hostCount = members.filter((member) => member.role === "host").length;

  async function handleRoleChange(memberId: string, nextRole: UserRole) {
    setPendingId(memberId);
    setError(null);

    try {
      const response = await fetch(`/api/host/members/${memberId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });

      const payload = (await response.json()) as {
        profile?: Profile;
        error?: string;
      };

      if (!response.ok || !payload.profile) {
        setError(payload.error ?? "Could not update member role.");
        return;
      }

      setMembers((prev) =>
        prev.map((member) =>
          member.id === memberId ? payload.profile! : member
        )
      );
    } catch {
      setError("Network error while updating member role.");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      <div className="divide-y divide-border rounded-xl border border-border bg-card">
        {members.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            No community members have signed in yet.
          </div>
        ) : (
          members.map((member) => {
            const isHost = member.role === "host";
            const isLastHost = isHost && hostCount <= 1;
            const isUpdating = pendingId === member.id;
            const isSelf = member.id === currentUserId;

            return (
              <div
                key={member.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-3">
                  {member.avatar_url ? (
                    <Image
                      src={member.avatar_url}
                      alt={member.username}
                      width={36}
                      height={36}
                      unoptimized
                      className="h-9 w-9 rounded-full border border-border object-cover"
                    />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary text-xs font-semibold">
                      {member.username.slice(0, 2).toUpperCase()}
                    </span>
                  )}

                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">
                        {member.username}
                      </span>
                      {isSelf && (
                        <span className="text-xs text-muted-foreground">
                          (You)
                        </span>
                      )}
                      <RoleBadge role={member.role} />
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">
                      Discord ID: {member.discord_id}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {isHost ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isUpdating || isLastHost}
                      title={
                        isLastHost
                          ? "At least one host is required"
                          : "Demote to member"
                      }
                      onClick={() => handleRoleChange(member.id, "member")}
                    >
                      {isUpdating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ArrowDown className="h-3.5 w-3.5" />
                      )}
                      Demote to Member
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isUpdating}
                      onClick={() => handleRoleChange(member.id, "host")}
                    >
                      {isUpdating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ArrowUp className="h-3.5 w-3.5" />
                      )}
                      Promote to Host
                    </Button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
