import { hasHostAccess } from "@/lib/auth/roles";
import { isSupabaseConfigured } from "@/lib/env";
import {
  isPollPastDeadline,
  tallyPollResults,
  type PollCreator,
  type PollDetails,
  type PollSummary,
} from "@/lib/polls/rules";
import { createClient } from "@/lib/supabase/server";
import type { Poll, PollOption, PollVote, UserRole } from "@/types/database";

interface RawPollSummaryRow extends Poll {
  creator: PollCreator | PollCreator[] | null;
  poll_options: Array<{ id: string; title: string; is_winner: boolean }> | null;
}

interface RawPollDetailsRow extends Poll {
  creator: PollCreator | PollCreator[] | null;
  poll_options: PollOption[] | null;
}

function unwrapCreator(
  raw: PollCreator | PollCreator[] | null
): PollCreator | null {
  return Array.isArray(raw) ? raw[0] ?? null : raw ?? null;
}

/**
 * Lazily finalizes any open poll whose deadline has elapsed using the atomic
 * PostgreSQL finalize_poll RPC.
 */
export async function finalizePollIfExpired(poll: Poll): Promise<Poll> {
  if (!isPollPastDeadline(poll)) {
    return poll;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("finalize_poll", {
    target_poll_id: poll.id,
  });

  if (error) {
    console.error("finalize_poll RPC failed:", error.message);
    return poll;
  }

  if (data) {
    return data as Poll;
  }

  return poll;
}

export async function listPolls(options: {
  viewerRole: UserRole | null;
}): Promise<PollSummary[]> {
  if (!isSupabaseConfigured()) {
    return [];
  }

  const supabase = await createClient();
  let query = supabase
    .from("polls")
    .select(
      `
      id,
      title,
      theme,
      status,
      created_by,
      closes_at,
      published_at,
      closed_at,
      created_at,
      creator:profiles!polls_created_by_fkey (
        id,
        username,
        avatar_url
      ),
      poll_options (
        id,
        title,
        is_winner
      )
    `
    )
    .order("created_at", { ascending: false });

  if (!hasHostAccess(options.viewerRole)) {
    query = query.in("status", ["open", "closed"]);
  }

  const { data, error } = await query;
  if (error || !data) {
    if (error) {
      console.error("Failed to list polls:", error.message);
    }
    return [];
  }

  const rows = data as unknown as RawPollSummaryRow[];
  if (rows.length === 0) {
    return [];
  }

  const pollIds = rows.map((row) => row.id);
  const { data: voteRows, error: votesError } = await supabase
    .from("poll_votes")
    .select("poll_id")
    .in("poll_id", pollIds);

  if (votesError) {
    console.error("Failed to count poll votes:", votesError.message);
  }

  const voteCountByPoll = new Map<string, number>();
  for (const vote of voteRows ?? []) {
    const pid = vote.poll_id as string;
    voteCountByPoll.set(pid, (voteCountByPoll.get(pid) ?? 0) + 1);
  }

  // Finalize any expired open polls before returning the directory.
  const summaries: PollSummary[] = [];
  for (const row of rows) {
    let pollRecord: Poll = {
      id: row.id,
      title: row.title,
      theme: row.theme,
      status: row.status,
      created_by: row.created_by,
      closes_at: row.closes_at,
      published_at: row.published_at,
      closed_at: row.closed_at,
      created_at: row.created_at,
    };

    const totalVotes = voteCountByPoll.get(row.id) ?? 0;

    if (isPollPastDeadline(pollRecord)) {
      pollRecord = await finalizePollIfExpired(pollRecord);
      if (pollRecord.status === "closed") {
        const { data: refreshedOptions } = await supabase
          .from("poll_options")
          .select("id, title, is_winner")
          .eq("poll_id", pollRecord.id);

        const winners = (refreshedOptions ?? [])
          .filter((opt) => opt.is_winner)
          .map((opt) => opt.title as string);

        summaries.push({
          ...pollRecord,
          optionCount: (refreshedOptions ?? []).length,
          totalVotes,
          winnerTitles: winners,
          creator: unwrapCreator(row.creator),
        });
        continue;
      }
    }

    const opts = row.poll_options ?? [];
    summaries.push({
      ...pollRecord,
      optionCount: opts.length,
      totalVotes,
      winnerTitles:
        pollRecord.status === "closed"
          ? opts.filter((o) => o.is_winner).map((o) => o.title)
          : [],
      creator: unwrapCreator(row.creator),
    });
  }

  return summaries;
}

export async function getPollDetails(
  pollId: string,
  currentUserId: string | null
): Promise<PollDetails | null> {
  if (!isSupabaseConfigured()) {
    return null;
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("polls")
    .select(
      `
      id,
      title,
      theme,
      status,
      created_by,
      closes_at,
      published_at,
      closed_at,
      created_at,
      creator:profiles!polls_created_by_fkey (
        id,
        username,
        avatar_url
      ),
      poll_options (
        id,
        poll_id,
        suggestion_id,
        tmdb_id,
        title,
        release_year,
        genres,
        overview,
        poster_path,
        position,
        is_winner
      )
    `
    )
    .eq("id", pollId)
    .maybeSingle();

  if (error || !data) {
    if (error) {
      console.error("Failed to fetch poll details:", error.message);
    }
    return null;
  }

  const row = data as unknown as RawPollDetailsRow;
  let poll: Poll = {
    id: row.id,
    title: row.title,
    theme: row.theme,
    status: row.status,
    created_by: row.created_by,
    closes_at: row.closes_at,
    published_at: row.published_at,
    closed_at: row.closed_at,
    created_at: row.created_at,
  };

  let options = row.poll_options ?? [];

  if (isPollPastDeadline(poll)) {
    const finalized = await finalizePollIfExpired(poll);
    if (finalized.status === "closed" && poll.status !== "closed") {
      poll = finalized;
      const { data: refreshedOptions } = await supabase
        .from("poll_options")
        .select("*")
        .eq("poll_id", poll.id)
        .returns<PollOption[]>();
      if (refreshedOptions) {
        options = refreshedOptions;
      }
    }
  }

  const { data: voteRows, error: votesError } = await supabase
    .from("poll_votes")
    .select("poll_option_id, user_id")
    .eq("poll_id", poll.id)
    .returns<Array<Pick<PollVote, "poll_option_id" | "user_id">>>();

  if (votesError) {
    console.error("Failed to load poll votes:", votesError.message);
  }

  return tallyPollResults({
    poll,
    options,
    votes: voteRows ?? [],
    currentUserId,
    creator: unwrapCreator(row.creator),
  });
}
