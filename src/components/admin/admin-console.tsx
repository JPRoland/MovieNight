"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Archive,
  Ban,
  CheckCircle2,
  ClipboardList,
  Loader2,
  RotateCcw,
  Save,
  Settings,
  ShieldAlert,
  Users,
} from "lucide-react";
import { RoleBadge } from "@/components/layout/role-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AuditLogWithActor } from "@/lib/settings/service";
import { cn } from "@/lib/utils";
import type { CommunitySettings, Profile, Suggestion, UserRole } from "@/types/database";

type AdminTab = "members" | "settings" | "moderation" | "audit";

interface AdminConsoleProps {
  currentUserId: string;
  initialMembers: Profile[];
  initialSettings: CommunitySettings;
  initialRestorableSuggestions: Suggestion[];
  activeSuggestionCount: number;
  initialAuditLogs: AuditLogWithActor[];
}

function formatUtcTimestamp(iso: string): string {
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

export function AdminConsole({
  currentUserId,
  initialMembers,
  initialSettings,
  initialRestorableSuggestions,
  activeSuggestionCount,
  initialAuditLogs,
}: AdminConsoleProps) {
  const router = useRouter();
  const [tab, setTab] = useState<AdminTab>("members");

  // Members state
  const [members, setMembers] = useState<Profile[]>(initialMembers);
  const [pendingMemberId, setPendingMemberId] = useState<string | null>(null);

  // Settings state
  const [maxSuggestionsUnlimited, setMaxSuggestionsUnlimited] = useState(
    initialSettings.max_active_suggestions_per_user === null
  );
  const [maxSuggestionsValue, setMaxSuggestionsValue] = useState(
    initialSettings.max_active_suggestions_per_user ?? 3
  );
  const [exemptStaff, setExemptStaff] = useState(
    initialSettings.exempt_staff_from_suggestion_limit
  );
  const [maxUpvotesUnlimited, setMaxUpvotesUnlimited] = useState(
    initialSettings.max_active_upvotes_per_user === null
  );
  const [maxUpvotesValue, setMaxUpvotesValue] = useState(
    initialSettings.max_active_upvotes_per_user ?? 5
  );
  const [cooldownDays, setCooldownDays] = useState(
    initialSettings.resuggestion_cooldown_days
  );
  const [defaultPollDurationHours, setDefaultPollDurationHours] = useState(
    initialSettings.default_poll_duration_hours
  );
  const [minPollOptions, setMinPollOptions] = useState(
    initialSettings.min_poll_options
  );
  const [maxPollOptions, setMaxPollOptions] = useState(
    initialSettings.max_poll_options
  );
  const [defaultAiThreshold, setDefaultAiThreshold] = useState(
    initialSettings.default_ai_threshold
  );
  const [aiMatchingEnabled, setAiMatchingEnabled] = useState(
    initialSettings.ai_matching_enabled
  );
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Moderation state
  const [restorable, setRestorable] = useState<Suggestion[]>(
    initialRestorableSuggestions
  );
  const [olderThanDays, setOlderThanDays] = useState(30);
  const [isModerating, setIsModerating] = useState(false);

  // Feedback
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeAdminCount = members.filter(
    (member) => member.role === "admin" && !member.is_banned
  ).length;

  async function handleUpdateMember(
    memberId: string,
    payloadBody: { role?: UserRole; isBanned?: boolean }
  ) {
    setError(null);
    setNotice(null);
    setPendingMemberId(memberId);

    try {
      const response = await fetch(`/api/admin/members/${memberId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadBody),
      });

      const payload = (await response.json()) as {
        profile?: Profile;
        error?: string;
      };

      if (!response.ok || !payload.profile) {
        setError(payload.error ?? "Failed to update member.");
        return;
      }

      setMembers((prev) =>
        prev.map((member) =>
          member.id === memberId ? payload.profile! : member
        )
      );
      setNotice(`Updated ${payload.profile.username}.`);
      router.refresh();
    } catch {
      setError("Network error while updating member.");
    } finally {
      setPendingMemberId(null);
    }
  }

  async function handleSaveSettings(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (maxPollOptions < minPollOptions) {
      setError("Max poll options must be greater than or equal to min poll options.");
      return;
    }

    setIsSavingSettings(true);
    try {
      const response = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maxActiveSuggestionsPerUser: maxSuggestionsUnlimited
            ? null
            : Math.max(1, maxSuggestionsValue),
          exemptStaffFromSuggestionLimit: exemptStaff,
          maxActiveUpvotesPerUser: maxUpvotesUnlimited
            ? null
            : Math.max(1, maxUpvotesValue),
          resuggestionCooldownDays: Math.max(0, cooldownDays),
          defaultPollDurationHours: Math.min(
            720,
            Math.max(1, defaultPollDurationHours)
          ),
          minPollOptions: Math.min(20, Math.max(2, minPollOptions)),
          maxPollOptions: Math.min(25, Math.max(2, maxPollOptions)),
          defaultAiThreshold: Math.min(100, Math.max(0, defaultAiThreshold)),
          aiMatchingEnabled,
        }),
      });

      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? "Failed to save community settings.");
        return;
      }

      setNotice("Community settings saved.");
      router.refresh();
    } catch {
      setError("Network error while saving settings.");
    } finally {
      setIsSavingSettings(false);
    }
  }

  async function handleBulkArchive(
    body: { mode: "zero_upvotes" } | { mode: "older_than_days"; olderThanDays: number }
  ) {
    setError(null);
    setNotice(null);
    setIsModerating(true);

    try {
      const response = await fetch("/api/admin/suggestions/bulk-archive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const payload = (await response.json()) as {
        archivedCount?: number;
        error?: string;
      };

      if (!response.ok) {
        setError(payload.error ?? "Bulk archive failed.");
        return;
      }

      setNotice(
        `Archived ${payload.archivedCount ?? 0} suggestion${payload.archivedCount === 1 ? "" : "s"}.`
      );
      router.refresh();
    } catch {
      setError("Network error during bulk archive.");
    } finally {
      setIsModerating(false);
    }
  }

  async function handleRestoreSuggestion(suggestionId: string) {
    setError(null);
    setNotice(null);
    setIsModerating(true);

    try {
      const response = await fetch(`/api/admin/suggestions/${suggestionId}`, {
        method: "PATCH",
      });

      const payload = (await response.json()) as {
        suggestion?: Suggestion;
        error?: string;
      };

      if (!response.ok || !payload.suggestion) {
        setError(payload.error ?? "Could not restore suggestion.");
        return;
      }

      setRestorable((prev) => prev.filter((item) => item.id !== suggestionId));
      setNotice(`Restored "${payload.suggestion.title}" to the active board.`);
      router.refresh();
    } catch {
      setError("Network error while restoring suggestion.");
    } finally {
      setIsModerating(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="inline-flex flex-wrap rounded-xl border border-border bg-card p-1">
        <Button
          type="button"
          size="sm"
          variant={tab === "members" ? "secondary" : "ghost"}
          onClick={() => setTab("members")}
        >
          <Users className="h-4 w-4" />
          Members &amp; Roles ({members.length})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === "settings" ? "secondary" : "ghost"}
          onClick={() => setTab("settings")}
        >
          <Settings className="h-4 w-4" />
          Community Settings
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === "moderation" ? "secondary" : "ghost"}
          onClick={() => setTab("moderation")}
        >
          <Archive className="h-4 w-4" />
          Board Moderation
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === "audit" ? "secondary" : "ghost"}
          onClick={() => setTab("audit")}
        >
          <ClipboardList className="h-4 w-4" />
          Audit Log ({initialAuditLogs.length})
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {tab === "members" && (
        <div className="divide-y divide-border rounded-xl border border-border bg-card">
          {members.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No community members have signed in yet.
            </div>
          ) : (
            members.map((member) => {
              const isUpdating = pendingMemberId === member.id;
              const isSelf = member.id === currentUserId;
              const isLastActiveAdmin =
                member.role === "admin" &&
                !member.is_banned &&
                activeAdminCount <= 1;

              return (
                <div
                  key={member.id}
                  className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between"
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
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-foreground">
                          {member.username}
                        </span>
                        {isSelf && (
                          <span className="text-xs text-muted-foreground">
                            (You)
                          </span>
                        )}
                        <RoleBadge role={member.role} />
                        {member.is_banned && (
                          <Badge
                            variant="outline"
                            className="border-rose-500/40 bg-rose-500/15 text-rose-300"
                          >
                            Suspended
                          </Badge>
                        )}
                      </div>
                      <p className="font-mono text-xs text-muted-foreground">
                        Discord ID: {member.discord_id}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-lg border border-border bg-background/60 p-0.5">
                      {(["member", "host", "admin"] as const).map((roleOption) => {
                        const isActiveRole = member.role === roleOption;
                        const wouldDemoteLastAdmin =
                          isLastActiveAdmin && roleOption !== "admin";

                        return (
                          <Button
                            key={roleOption}
                            type="button"
                            size="sm"
                            variant={isActiveRole ? "secondary" : "ghost"}
                            className="h-7 px-2.5 text-xs capitalize"
                            disabled={
                              isUpdating || isActiveRole || wouldDemoteLastAdmin
                            }
                            title={
                              wouldDemoteLastAdmin
                                ? "At least one active admin is required"
                                : `Set role to ${roleOption}`
                            }
                            onClick={() =>
                              handleUpdateMember(member.id, { role: roleOption })
                            }
                          >
                            {roleOption}
                          </Button>
                        );
                      })}
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant={member.is_banned ? "outline" : "destructive"}
                      disabled={isUpdating || isSelf || isLastActiveAdmin}
                      title={
                        isSelf
                          ? "You cannot suspend yourself"
                          : isLastActiveAdmin
                            ? "Cannot suspend the last active admin"
                            : member.is_banned
                              ? "Restore member access"
                              : "Suspend member"
                      }
                      onClick={() =>
                        handleUpdateMember(member.id, {
                          isBanned: !member.is_banned,
                        })
                      }
                    >
                      {isUpdating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Ban className="h-3.5 w-3.5" />
                      )}
                      {member.is_banned ? "Unsuspend" : "Suspend"}
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === "settings" && (
        <form onSubmit={handleSaveSettings} className="space-y-6">
          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Suggestion &amp; Upvote Limits
                </CardTitle>
                <CardDescription>
                  Control how many active suggestions and upvotes each member
                  can hold at once.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="max-suggestions"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Max Active Suggestions Per User
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={maxSuggestionsUnlimited}
                        onChange={(event) =>
                          setMaxSuggestionsUnlimited(event.target.checked)
                        }
                      />
                      Unlimited
                    </label>
                  </div>
                  <Input
                    id="max-suggestions"
                    type="number"
                    min={1}
                    max={100}
                    disabled={maxSuggestionsUnlimited}
                    value={maxSuggestionsValue}
                    onChange={(event) =>
                      setMaxSuggestionsValue(
                        Number.parseInt(event.target.value, 10) || 1
                      )
                    }
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={exemptStaff}
                    onChange={(event) => setExemptStaff(event.target.checked)}
                  />
                  Exempt hosts and admins from the suggestion limit
                </label>

                <div className="space-y-2 border-t border-border pt-4">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="max-upvotes"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Max Active Upvotes Per User
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={maxUpvotesUnlimited}
                        onChange={(event) =>
                          setMaxUpvotesUnlimited(event.target.checked)
                        }
                      />
                      Unlimited
                    </label>
                  </div>
                  <Input
                    id="max-upvotes"
                    type="number"
                    min={1}
                    max={100}
                    disabled={maxUpvotesUnlimited}
                    value={maxUpvotesValue}
                    onChange={(event) =>
                      setMaxUpvotesValue(
                        Number.parseInt(event.target.value, 10) || 1
                      )
                    }
                  />
                </div>

                <div className="space-y-1.5 border-t border-border pt-4">
                  <label
                    htmlFor="cooldown-days"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Re-suggestion Cooldown After Winning (Days, 0 = none)
                  </label>
                  <Input
                    id="cooldown-days"
                    type="number"
                    min={0}
                    max={365}
                    value={cooldownDays}
                    onChange={(event) =>
                      setCooldownDays(
                        Number.parseInt(event.target.value, 10) || 0
                      )
                    }
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Poll &amp; AI Defaults
                </CardTitle>
                <CardDescription>
                  Configure poll creation bounds, default deadline, and Gemini
                  theme matching behavior.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="default-duration"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Default Poll Duration (Hours)
                  </label>
                  <Input
                    id="default-duration"
                    type="number"
                    min={1}
                    max={720}
                    value={defaultPollDurationHours}
                    onChange={(event) =>
                      setDefaultPollDurationHours(
                        Number.parseInt(event.target.value, 10) || 48
                      )
                    }
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="min-poll-options"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Min Poll Options
                    </label>
                    <Input
                      id="min-poll-options"
                      type="number"
                      min={2}
                      max={20}
                      value={minPollOptions}
                      onChange={(event) =>
                        setMinPollOptions(
                          Number.parseInt(event.target.value, 10) || 2
                        )
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="max-poll-options"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Max Poll Options
                    </label>
                    <Input
                      id="max-poll-options"
                      type="number"
                      min={2}
                      max={25}
                      value={maxPollOptions}
                      onChange={(event) =>
                        setMaxPollOptions(
                          Number.parseInt(event.target.value, 10) || 12
                        )
                      }
                    />
                  </div>
                </div>

                <div className="space-y-3 border-t border-border pt-4">
                  <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiMatchingEnabled}
                      onChange={(event) =>
                        setAiMatchingEnabled(event.target.checked)
                      }
                    />
                    Enable AI Theme Matching (Gemini) for hosts
                  </label>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="default-ai-threshold"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Default AI Relevance Threshold (0–100)
                    </label>
                    <Input
                      id="default-ai-threshold"
                      type="number"
                      min={0}
                      max={100}
                      value={defaultAiThreshold}
                      onChange={(event) =>
                        setDefaultAiThreshold(
                          Number.parseInt(event.target.value, 10) || 60
                        )
                      }
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={isSavingSettings}>
              {isSavingSettings ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save Community Settings
            </Button>
          </div>
        </form>
      )}

      {tab === "moderation" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Bulk Cleanup ({activeSuggestionCount} active)
              </CardTitle>
              <CardDescription>
                Archive stale or un-upvoted suggestions from the active board.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/50 p-3">
                <div>
                  <p className="text-sm font-medium">Zero-Upvote Cleanup</p>
                  <p className="text-xs text-muted-foreground">
                    Archive all active suggestions that currently have 0 upvotes.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isModerating}
                  onClick={() => handleBulkArchive({ mode: "zero_upvotes" })}
                >
                  Archive 0-Upvote
                </Button>
              </div>

              <div className="flex flex-col gap-3 rounded-lg border border-border bg-background/50 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium">Stale Suggestion Cleanup</p>
                  <p className="text-xs text-muted-foreground">
                    Archive active suggestions older than the specified days.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={1}
                    max={365}
                    value={olderThanDays}
                    onChange={(event) =>
                      setOlderThanDays(
                        Number.parseInt(event.target.value, 10) || 30
                      )
                    }
                    className="w-20"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isModerating}
                    onClick={() =>
                      handleBulkArchive({
                        mode: "older_than_days",
                        olderThanDays,
                      })
                    }
                  >
                    Archive Old
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Restore Watched / Archived Suggestions
              </CardTitle>
              <CardDescription>
                Move a previously watched or archived movie back to the active
                suggestion board.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {restorable.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No archived or watched suggestions found.
                </p>
              ) : (
                <div className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                  {restorable.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 p-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {item.title}
                          {item.release_year ? ` (${item.release_year})` : ""}
                        </p>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                          <Badge
                            variant={
                              item.status === "watched" ? "success" : "secondary"
                            }
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {item.status}
                          </Badge>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isModerating}
                        onClick={() => handleRestoreSuggestion(item.id)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Restore
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "audit" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              Recent Admin Activity
            </CardTitle>
          </CardHeader>
          <CardContent>
            {initialAuditLogs.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No admin actions recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border">
                {initialAuditLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-col gap-1 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {entry.action}
                        </Badge>
                        <span className="font-medium text-foreground">
                          {entry.actor?.username ?? "Admin"}
                        </span>
                        {entry.target_type && (
                          <span className="text-muted-foreground">
                            → {entry.target_type}
                          </span>
                        )}
                      </div>
                      {Object.keys(entry.details).length > 0 && (
                        <p
                          className={cn(
                            "font-mono text-[11px] text-muted-foreground"
                          )}
                        >
                          {JSON.stringify(entry.details)}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 text-muted-foreground">
                      {formatUtcTimestamp(entry.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
