import { describe, expect, it } from "vitest";
import {
  clampRelevanceScore,
  isIncludedWithOverrides,
  normalizeAiThemeMatches,
  resolveCuratedTmdbPool,
  ThemeMatchError,
  type ThemeCandidateMovie,
} from "./theme-types";

const candidates: ThemeCandidateMovie[] = [
  {
    suggestionId: "s1",
    tmdbId: 78,
    title: "Blade Runner",
    releaseYear: 1982,
    genres: ["Science Fiction", "Drama"],
    overview: "Rainy cyberpunk future.",
  },
  {
    suggestionId: "s2",
    tmdbId: 129,
    title: "Spirited Away",
    releaseYear: 2001,
    genres: ["Animation", "Fantasy"],
    overview: "Magical spirit bathhouse.",
  },
  {
    suggestionId: "s3",
    tmdbId: 603,
    title: "The Matrix",
    releaseYear: 1999,
    genres: ["Action", "Science Fiction"],
    overview: "Simulated reality rebellion.",
  },
];

describe("clampRelevanceScore", () => {
  it("clamps and rounds scores within 0..100", () => {
    expect(clampRelevanceScore(87.6)).toBe(88);
    expect(clampRelevanceScore(-10)).toBe(0);
    expect(clampRelevanceScore(140)).toBe(100);
    expect(clampRelevanceScore(Number.NaN)).toBe(0);
  });
});

describe("normalizeAiThemeMatches", () => {
  it("validates, sorts descending, ignores unknown IDs, and fills missing candidates", () => {
    const matches = normalizeAiThemeMatches(
      {
        results: [
          {
            suggestionId: "s2",
            score: 18,
            explanation: "Fantasy animation without cyberpunk themes.",
          },
          {
            suggestionId: "hallucinated-id",
            score: 99,
            explanation: "Should be ignored.",
          },
          {
            suggestionId: "s1",
            score: 94.4,
            explanation: "Classic rain-soaked sci-fi noir.",
          },
        ],
      },
      candidates,
      60
    );

    expect(matches).toEqual([
      {
        suggestionId: "s1",
        score: 94,
        matches: true,
        explanation: "Classic rain-soaked sci-fi noir.",
      },
      {
        suggestionId: "s2",
        score: 18,
        matches: false,
        explanation: "Fantasy animation without cyberpunk themes.",
      },
      {
        suggestionId: "s3",
        score: 0,
        matches: false,
        explanation: "Not returned in model evaluation; review manually.",
      },
    ]);
  });

  it("throws ThemeMatchError when response structure is invalid", () => {
    expect(() =>
      normalizeAiThemeMatches({ wrongKey: [] }, candidates, 60)
    ).toThrowError(ThemeMatchError);
  });
});

describe("isIncludedWithOverrides & resolveCuratedTmdbPool", () => {
  const matches = [
    { suggestionId: "s1", score: 92, matches: true, explanation: "Strong fit" },
    { suggestionId: "s2", score: 25, matches: false, explanation: "Poor fit" },
    { suggestionId: "s3", score: 65, matches: true, explanation: "Solid fit" },
  ];

  it("uses threshold when no manual override is set", () => {
    expect(
      isIncludedWithOverrides({
        suggestionId: "s3",
        score: 65,
        threshold: 60,
        overrides: {},
      })
    ).toBe(true);

    expect(
      isIncludedWithOverrides({
        suggestionId: "s3",
        score: 65,
        threshold: 70,
        overrides: {},
      })
    ).toBe(false);
  });

  it("honors host include and exclude overrides regardless of threshold", () => {
    const pool = resolveCuratedTmdbPool({
      candidates,
      matches,
      threshold: 60,
      overrides: {
        s2: true, // manually include low-scoring movie
        s3: false, // manually exclude high-scoring movie
      },
    });

    expect(Array.from(pool).sort((a, b) => a - b)).toEqual([78, 129]);
  });
});
