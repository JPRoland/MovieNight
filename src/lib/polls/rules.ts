import type { Poll, PollOption, PollStatus, PollVote } from "@/types/database";

export interface PollOptionInput {
  suggestionId?: string | null;
  tmdbId: number;
  title: string;
  releaseYear: number | null;
  genres: string[];
  overview: string;
  posterPath: string | null;
}

export interface PollOptionWithVotes extends PollOption {
  voteCount: number;
  votePercentage: number;
}

export interface PollCreator {
  id: string;
  username: string;
  avatar_url: string | null;
}

export interface PollDetails {
  poll: Poll;
  creator: PollCreator | null;
  options: PollOptionWithVotes[];
  totalVotes: number;
  userVotedOptionId: string | null;
  winners: PollOptionWithVotes[];
  isTie: boolean;
}

export interface PollSummary extends Poll {
  optionCount: number;
  totalVotes: number;
  winnerTitles: string[];
  creator: PollCreator | null;
}

export function isPollPastDeadline(
  poll: Pick<Poll, "status" | "closes_at">,
  now: Date = new Date()
): boolean {
  if (poll.status !== "open" || !poll.closes_at) {
    return false;
  }
  const closesAtMs = new Date(poll.closes_at).getTime();
  return Number.isFinite(closesAtMs) && closesAtMs <= now.getTime();
}

export function getEffectivePollStatus(
  poll: Pick<Poll, "status" | "closes_at">,
  now: Date = new Date()
): PollStatus {
  if (isPollPastDeadline(poll, now)) {
    return "closed";
  }
  return poll.status;
}

export function validatePollDeadline(
  closesAtRaw: string | null | undefined,
  now: Date = new Date()
): { ok: true; closesAtIso: string } | { ok: false; error: string } {
  if (!closesAtRaw) {
    return { ok: false, error: "A closing deadline is required to publish a poll." };
  }

  const parsed = new Date(closesAtRaw);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: "Invalid closing deadline date." };
  }

  if (parsed.getTime() <= now.getTime()) {
    return { ok: false, error: "Closing deadline must be in the future." };
  }

  return { ok: true, closesAtIso: parsed.toISOString() };
}

export interface PollOptionBounds {
  minOptions: number;
  maxOptions: number;
}

export function validatePollOptions(
  options: readonly PollOptionInput[],
  bounds: PollOptionBounds = { minOptions: 2, maxOptions: 12 }
): { ok: true } | { ok: false; error: string } {
  if (options.length < bounds.minOptions) {
    return {
      ok: false,
      error: `Select at least ${bounds.minOptions} movies for a poll.`,
    };
  }

  if (options.length > bounds.maxOptions) {
    return {
      ok: false,
      error: `A poll can include at most ${bounds.maxOptions} movies.`,
    };
  }

  const seenTmdbIds = new Set<number>();
  for (const option of options) {
    if (seenTmdbIds.has(option.tmdbId)) {
      return {
        ok: false,
        error: "Duplicate movies are not allowed in the same poll.",
      };
    }
    seenTmdbIds.add(option.tmdbId);
  }

  return { ok: true };
}

export function canVoteOnPoll(
  poll: Pick<Poll, "status" | "closes_at">,
  now: Date = new Date()
): { ok: true } | { ok: false; status: number; error: string } {
  if (poll.status === "draft") {
    return {
      ok: false,
      status: 400,
      error: "Cannot vote on a draft poll before it is published.",
    };
  }

  if (poll.status === "closed" || isPollPastDeadline(poll, now)) {
    return {
      ok: false,
      status: 409,
      error: "This poll is closed and no longer accepts votes.",
    };
  }

  return { ok: true };
}

export function computeWinningOptionIds(
  options: readonly Pick<PollOption, "id">[],
  votes: readonly Pick<PollVote, "poll_option_id">[]
): Set<string> {
  if (options.length === 0 || votes.length === 0) {
    return new Set();
  }

  const counts = new Map<string, number>();
  for (const option of options) {
    counts.set(option.id, 0);
  }

  for (const vote of votes) {
    if (counts.has(vote.poll_option_id)) {
      counts.set(
        vote.poll_option_id,
        (counts.get(vote.poll_option_id) ?? 0) + 1
      );
    }
  }

  let maxVotes = 0;
  for (const count of counts.values()) {
    if (count > maxVotes) {
      maxVotes = count;
    }
  }

  if (maxVotes === 0) {
    return new Set();
  }

  const winnerIds = new Set<string>();
  for (const [optionId, count] of counts.entries()) {
    if (count === maxVotes) {
      winnerIds.add(optionId);
    }
  }

  return winnerIds;
}

export function tallyPollResults(params: {
  poll: Poll;
  options: readonly PollOption[];
  votes: readonly Pick<PollVote, "poll_option_id" | "user_id">[];
  currentUserId: string | null;
  creator: PollCreator | null;
}): PollDetails {
  const counts = new Map<string, number>();
  let userVotedOptionId: string | null = null;

  for (const vote of params.votes) {
    counts.set(
      vote.poll_option_id,
      (counts.get(vote.poll_option_id) ?? 0) + 1
    );
    if (params.currentUserId && vote.user_id === params.currentUserId) {
      userVotedOptionId = vote.poll_option_id;
    }
  }

  const totalVotes = params.votes.length;
  const sortedOptions = [...params.options].sort(
    (a, b) => a.position - b.position
  );

  const computedWinnerIds =
    params.poll.status === "closed"
      ? computeWinningOptionIds(sortedOptions, params.votes)
      : new Set<string>();

  const optionsWithVotes: PollOptionWithVotes[] = sortedOptions.map(
    (option) => {
      const voteCount = counts.get(option.id) ?? 0;
      const votePercentage =
        totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
      const isWinner =
        params.poll.status === "closed"
          ? option.is_winner || computedWinnerIds.has(option.id)
          : false;

      return {
        ...option,
        is_winner: isWinner,
        voteCount,
        votePercentage,
      };
    }
  );

  const winners =
    params.poll.status === "closed"
      ? optionsWithVotes.filter((option) => option.is_winner)
      : [];

  return {
    poll: params.poll,
    creator: params.creator,
    options: optionsWithVotes,
    totalVotes,
    userVotedOptionId,
    winners,
    isTie: winners.length > 1,
  };
}
