import { describe, expect, it } from "vitest";
import {
  canArchiveSuggestion,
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

describe("canArchiveSuggestion", () => {
  it("allows submitter or host to archive active suggestions", () => {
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
  });

  it("rejects non-submitter members with 403", () => {
    expect(
      canArchiveSuggestion(
        { suggested_by: "u1", status: "active" },
        { id: "u2", role: "member" }
      )
    ).toEqual({
      ok: false,
      status: 403,
      error: "Only the submitter or a host can remove this suggestion.",
    });
  });

  it("rejects archiving watched or already archived suggestions with 400", () => {
    expect(
      canArchiveSuggestion(
        { suggested_by: "u1", status: "watched" },
        { id: "u1", role: "host" }
      )
    ).toEqual({
      ok: false,
      status: 400,
      error: "Only active suggestions can be removed from the board.",
    });
  });
});

describe("mapSuggestionInsertError", () => {
  it("maps Postgres 23505 unique violation to 409 Conflict", () => {
    expect(mapSuggestionInsertError({ code: "23505" })).toEqual({
      status: 409,
      error: "This movie is already on the active suggestion board.",
    });
  });

  it("maps unexpected errors to 500", () => {
    expect(mapSuggestionInsertError({ code: "42501" })).toEqual({
      status: 500,
      error: "Failed to save movie suggestion.",
    });
  });
});
