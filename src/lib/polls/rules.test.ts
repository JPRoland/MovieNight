import { describe, expect, it } from "vitest";
import type { Poll, PollOption } from "@/types/database";
import {
  canVoteOnPoll,
  computeWinningOptionIds,
  getEffectivePollStatus,
  isPollPastDeadline,
  tallyPollResults,
  validatePollDeadline,
  validatePollOptions,
  type PollOptionInput,
} from "./rules";

function makePoll(overrides: Partial<Poll> = {}): Poll {
  return {
    id: "poll-1",
    title: "Friday Movie Night",
    theme: null,
    status: "open",
    created_by: "host-1",
    closes_at: "2026-12-20T20:00:00.000Z",
    published_at: "2026-12-13T20:00:00.000Z",
    closed_at: null,
    created_at: "2026-12-13T19:00:00.000Z",
    ...overrides,
  };
}

function makeOption(overrides: Partial<PollOption> = {}): PollOption {
  return {
    id: "opt-1",
    poll_id: "poll-1",
    suggestion_id: null,
    tmdb_id: 100,
    title: "Movie A",
    release_year: 2020,
    genres: ["Action"],
    overview: "Overview",
    poster_path: null,
    position: 0,
    is_winner: false,
    ...overrides,
  };
}

function makeOptionInput(tmdbId: number): PollOptionInput {
  return {
    tmdbId,
    title: `Movie ${tmdbId}`,
    releaseYear: 2020,
    genres: ["Drama"],
    overview: "Overview",
    posterPath: null,
  };
}

describe("isPollPastDeadline & getEffectivePollStatus", () => {
  const now = new Date("2026-12-15T12:00:00.000Z");

  it("treats open polls before deadline as open", () => {
    const poll = makePoll({ closes_at: "2026-12-16T12:00:00.000Z" });
    expect(isPollPastDeadline(poll, now)).toBe(false);
    expect(getEffectivePollStatus(poll, now)).toBe("open");
  });

  it("treats open polls at or past deadline as closed", () => {
    const poll = makePoll({ closes_at: "2026-12-15T12:00:00.000Z" });
    expect(isPollPastDeadline(poll, now)).toBe(true);
    expect(getEffectivePollStatus(poll, now)).toBe("closed");
  });

  it("does not mark drafts past deadline as closed", () => {
    const draft = makePoll({
      status: "draft",
      closes_at: "2026-12-10T12:00:00.000Z",
    });
    expect(isPollPastDeadline(draft, now)).toBe(false);
    expect(getEffectivePollStatus(draft, now)).toBe("draft");
  });
});

describe("validatePollDeadline", () => {
  const now = new Date("2026-12-13T12:00:00.000Z");

  it("rejects missing, invalid, or past deadlines", () => {
    expect(validatePollDeadline(null, now).ok).toBe(false);
    expect(validatePollDeadline("not-a-date", now).ok).toBe(false);
    expect(validatePollDeadline("2026-12-13T11:59:00.000Z", now).ok).toBe(
      false
    );
  });

  it("accepts future deadlines and normalizes to ISO", () => {
    const result = validatePollDeadline("2026-12-14T18:30:00.000Z", now);
    expect(result).toEqual({
      ok: true,
      closesAtIso: "2026-12-14T18:30:00.000Z",
    });
  });
});

describe("validatePollOptions", () => {
  it("requires between 2 and 12 unique movies", () => {
    expect(validatePollOptions([makeOptionInput(1)]).ok).toBe(false);
    expect(
      validatePollOptions(Array.from({ length: 13 }, (_, i) => makeOptionInput(i + 1))).ok
    ).toBe(false);
    expect(
      validatePollOptions([makeOptionInput(10), makeOptionInput(10)]).ok
    ).toBe(false);
    expect(
      validatePollOptions([makeOptionInput(10), makeOptionInput(20)]).ok
    ).toBe(true);
    expect(
      validatePollOptions(
        [makeOptionInput(1), makeOptionInput(2)],
        { minOptions: 3, maxOptions: 6 }
      ).ok
    ).toBe(false);
    expect(
      validatePollOptions(
        [makeOptionInput(1), makeOptionInput(2), makeOptionInput(3)],
        { minOptions: 3, maxOptions: 6 }
      ).ok
    ).toBe(true);
  });
});

describe("canVoteOnPoll", () => {
  const now = new Date("2026-12-15T12:00:00.000Z");

  it("rejects draft and closed/expired polls", () => {
    expect(canVoteOnPoll(makePoll({ status: "draft" }), now)).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(canVoteOnPoll(makePoll({ status: "closed" }), now)).toMatchObject({
      ok: false,
      status: 409,
    });
    expect(
      canVoteOnPoll(
        makePoll({ status: "open", closes_at: "2026-12-15T11:00:00.000Z" }),
        now
      )
    ).toMatchObject({ ok: false, status: 409 });
  });

  it("allows voting on open polls before deadline", () => {
    expect(
      canVoteOnPoll(
        makePoll({ status: "open", closes_at: "2026-12-16T12:00:00.000Z" }),
        now
      )
    ).toEqual({ ok: true });
  });
});

describe("computeWinningOptionIds & tallyPollResults", () => {
  const optA = makeOption({ id: "opt-a", tmdb_id: 1, title: "Alien", position: 0 });
  const optB = makeOption({ id: "opt-b", tmdb_id: 2, title: "Blade Runner", position: 1 });
  const optC = makeOption({ id: "opt-c", tmdb_id: 3, title: "Cure", position: 2 });

  it("returns empty winners when zero votes were cast", () => {
    expect(computeWinningOptionIds([optA, optB], []).size).toBe(0);
  });

  it("identifies a single clear winner and computes vote percentages", () => {
    const details = tallyPollResults({
      poll: makePoll({ status: "closed" }),
      options: [optA, optB, optC],
      votes: [
        { poll_option_id: "opt-b", user_id: "u1" },
        { poll_option_id: "opt-b", user_id: "u2" },
        { poll_option_id: "opt-a", user_id: "u3" },
      ],
      currentUserId: "u2",
      creator: null,
    });

    expect(details.totalVotes).toBe(3);
    expect(details.userVotedOptionId).toBe("opt-b");
    expect(details.isTie).toBe(false);
    expect(details.winners.map((w) => w.id)).toEqual(["opt-b"]);
    expect(details.options[0].votePercentage).toBe(33);
    expect(details.options[1].votePercentage).toBe(67);
  });

  it("supports co-winners when top options tie", () => {
    const details = tallyPollResults({
      poll: makePoll({ status: "closed" }),
      options: [optA, optB, optC],
      votes: [
        { poll_option_id: "opt-a", user_id: "u1" },
        { poll_option_id: "opt-c", user_id: "u2" },
      ],
      currentUserId: "u1",
      creator: null,
    });

    expect(details.isTie).toBe(true);
    expect(details.winners.map((w) => w.id)).toEqual(["opt-a", "opt-c"]);
  });

  it("does not crown winners while poll is still open", () => {
    const details = tallyPollResults({
      poll: makePoll({ status: "open" }),
      options: [optA, optB],
      votes: [{ poll_option_id: "opt-a", user_id: "u1" }],
      currentUserId: "u1",
      creator: null,
    });

    expect(details.winners).toEqual([]);
    expect(details.options[0].voteCount).toBe(1);
    expect(details.options[0].is_winner).toBe(false);
  });
});
