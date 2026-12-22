import { describe, expect, it } from "vitest";
import {
  canArchiveSuggestion,
  canRestoreSuggestion,
  checkResuggestionCooldown,
  checkSuggestionQuota,
  checkUpvoteQuota,
  mapSuggestionInsertError,
  parseSuggestionSort,
  parseSuggestionTab,
  sortSuggestions,
  type SuggestionWithMeta,
} from "./rules";

function makeSuggestion(
  overrides: Partial<SuggestionWithMeta>
): SuggestionWithMeta {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    tmdb_id: 100,
    title: "Movie",
    release_year: 2020,
    genres: ["Drama"],
    overview: "Overview",
    poster_path: null,
    status: "active",
    suggested_by: "user-1",
    watched_at: null,
    created_at: "2026-12-01T10:00:00.000Z",
    upvoteCount: 0,
    hasUpvoted: false,
    submitter: null,
    ...overrides,
  };
}

describe("parseSuggestionSort & parseSuggestionTab", () => {
  it("defaults to popular sort and active tab", () => {
    expect(parseSuggestionSort(undefined)).toBe("popular");
    expect(parseSuggestionSort("unknown")).toBe("popular");
    expect(parseSuggestionSort("recent")).toBe("recent");

    expect(parseSuggestionTab(undefined)).toBe("active");
    expect(parseSuggestionTab("other")).toBe("active");
    expect(parseSuggestionTab("watched")).toBe("watched");
  });
});

describe("sortSuggestions", () => {
  const a = makeSuggestion({
    id: "a",
    upvoteCount: 2,
    created_at: "2026-12-03T10:00:00.000Z",
  });
  const b = makeSuggestion({
    id: "b",
    upvoteCount: 5,
    created_at: "2026-12-01T10:00:00.000Z",
  });
  const c = makeSuggestion({
    id: "c",
    upvoteCount: 5,
    created_at: "2026-12-02T10:00:00.000Z",
  });

  it("sorts by upvote count descending and breaks ties by newest submission date", () => {
    expect(sortSuggestions([a, b, c], "popular").map((s) => s.id)).toEqual([
      "c",
      "b",
      "a",
    ]);
  });

  it("sorts by newest submission date first when sort is recent", () => {
    expect(sortSuggestions([b, a, c], "recent").map((s) => s.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
  });
});

describe("canArchiveSuggestion & canRestoreSuggestion", () => {
  it("allows submitter, host, or admin to archive active suggestions", () => {
    expect(
      canArchiveSuggestion(
        { suggested_by: "u1", status: "active" },
        { id: "u1", role: "member" }
      )
    ).toEqual({ ok: true });

    expect(
      canArchiveSuggestion(
        { suggested_by: "u1", status: "active" },
        { id: "u2", role: "host" }
      )
    ).toEqual({ ok: true });

    expect(
      canArchiveSuggestion(
        { suggested_by: "u1", status: "active" },
        { id: "u3", role: "admin" }
      )
    ).toEqual({ ok: true });
  });

  it("rejects non-submitter members with 403", () => {
    expect(
      canArchiveSuggestion(
        { suggested_by: "u1", status: "active" },
        { id: "u2", role: "member" }
      )
    ).toMatchObject({ ok: false, status: 403 });
  });

  it("rejects archiving watched or already archived suggestions with 400", () => {
    expect(
      canArchiveSuggestion(
        { suggested_by: "u1", status: "watched" },
        { id: "u1", role: "admin" }
      )
    ).toMatchObject({ ok: false, status: 400 });
  });

  it("allows only admins to restore archived or watched suggestions", () => {
    expect(canRestoreSuggestion({ status: "archived" }, { role: "admin" })).toEqual({
      ok: true,
    });
    expect(canRestoreSuggestion({ status: "watched" }, { role: "host" })).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(canRestoreSuggestion({ status: "active" }, { role: "admin" })).toMatchObject({
      ok: false,
      status: 400,
    });
  });
});

describe("checkSuggestionQuota", () => {
  it("allows unlimited suggestions when max is null", () => {
    expect(
      checkSuggestionQuota({
        activeCount: 10,
        maxActiveSuggestionsPerUser: null,
        exemptStaffFromSuggestionLimit: true,
        actorRole: "member",
      })
    ).toMatchObject({ allowed: true, limit: null, remaining: null });
  });

  it("enforces limits for members and respects staff exemption", () => {
    expect(
      checkSuggestionQuota({
        activeCount: 2,
        maxActiveSuggestionsPerUser: 3,
        exemptStaffFromSuggestionLimit: true,
        actorRole: "member",
      })
    ).toMatchObject({ allowed: true, remaining: 1 });

    expect(
      checkSuggestionQuota({
        activeCount: 3,
        maxActiveSuggestionsPerUser: 3,
        exemptStaffFromSuggestionLimit: true,
        actorRole: "member",
      })
    ).toMatchObject({ allowed: false, remaining: 0 });

    expect(
      checkSuggestionQuota({
        activeCount: 5,
        maxActiveSuggestionsPerUser: 3,
        exemptStaffFromSuggestionLimit: true,
        actorRole: "host",
      })
    ).toMatchObject({ allowed: true, exempt: true });

    expect(
      checkSuggestionQuota({
        activeCount: 3,
        maxActiveSuggestionsPerUser: 3,
        exemptStaffFromSuggestionLimit: false,
        actorRole: "host",
      })
    ).toMatchObject({ allowed: false, exempt: false });
  });
});

describe("checkResuggestionCooldown & checkUpvoteQuota", () => {
  it("blocks resuggestions inside cooldown window and allows after expiry", () => {
    const now = new Date("2026-12-22T12:00:00.000Z");

    expect(
      checkResuggestionCooldown({
        watchedAt: "2026-12-15T12:00:00.000Z",
        cooldownDays: 0,
        now,
      })
    ).toEqual({ allowed: true });

    expect(
      checkResuggestionCooldown({
        watchedAt: "2026-12-15T12:00:00.000Z",
        cooldownDays: 14,
        now,
      })
    ).toMatchObject({ allowed: false });

    expect(
      checkResuggestionCooldown({
        watchedAt: "2026-12-01T12:00:00.000Z",
        cooldownDays: 14,
        now,
      })
    ).toEqual({ allowed: true });
  });

  it("enforces max active upvotes when configured", () => {
    expect(
      checkUpvoteQuota({ activeUpvoteCount: 9, maxActiveUpvotesPerUser: null })
    ).toEqual({ allowed: true });

    expect(
      checkUpvoteQuota({ activeUpvoteCount: 4, maxActiveUpvotesPerUser: 5 })
    ).toEqual({ allowed: true });

    expect(
      checkUpvoteQuota({ activeUpvoteCount: 5, maxActiveUpvotesPerUser: 5 })
    ).toMatchObject({ allowed: false });
  });
});

describe("mapSuggestionInsertError", () => {
  it("maps Postgres 23505 unique violation to 409 Conflict", () => {
    expect(mapSuggestionInsertError({ code: "23505" })).toEqual({
      status: 409,
      error: "This movie is already on the active suggestion board.",
    });
  });

  it("maps trigger guardrails P0001 and P0002 to 400", () => {
    expect(
      mapSuggestionInsertError({ code: "P0001", message: "Limit reached" })
    ).toEqual({
      status: 400,
      error: "Limit reached",
    });

    expect(
      mapSuggestionInsertError({ code: "P0002", message: "On cooldown" })
    ).toEqual({
      status: 400,
      error: "On cooldown",
    });
  });

  it("maps unexpected errors to 500", () => {
    expect(mapSuggestionInsertError({ code: "42501" })).toEqual({
      status: 500,
      error: "Failed to save movie suggestion.",
    });
  });
});
