import { z } from "zod";

export const DEFAULT_THEME_MATCH_THRESHOLD = 60;

export interface ThemeCandidateMovie {
  suggestionId: string;
  tmdbId: number;
  title: string;
  releaseYear: number | null;
  genres: string[];
  overview: string;
}

export interface ThemeMatchResult {
  suggestionId: string;
  score: number;
  matches: boolean;
  explanation: string;
}

export class ThemeMatchError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ThemeMatchError";
    this.status = status;
  }
}

export const aiThemeItemSchema = z.object({
  suggestionId: z.string().min(1),
  score: z.number().finite(),
  explanation: z.string().trim().min(1).max(400),
});

export const aiThemeResponseSchema = z.object({
  results: z.array(aiThemeItemSchema),
});

export function clampRelevanceScore(rawScore: number): number {
  if (!Number.isFinite(rawScore)) {
    return 0;
  }
  return Math.round(Math.min(100, Math.max(0, rawScore)));
}

/**
 * Validates and normalizes structured LLM theme-matching output against the
 * exact set of input candidates (dropping hallucinated IDs and filling missing ones).
 */
export function normalizeAiThemeMatches(
  rawPayload: unknown,
  candidates: readonly ThemeCandidateMovie[],
  threshold: number = DEFAULT_THEME_MATCH_THRESHOLD
): ThemeMatchResult[] {
  const parsed = aiThemeResponseSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new ThemeMatchError(
      "AI returned an invalid theme evaluation format.",
      502
    );
  }

  const candidateIds = new Set(candidates.map((c) => c.suggestionId));
  const resultMap = new Map<string, ThemeMatchResult>();

  for (const item of parsed.data.results) {
    if (!candidateIds.has(item.suggestionId) || resultMap.has(item.suggestionId)) {
      continue;
    }
    const score = clampRelevanceScore(item.score);
    resultMap.set(item.suggestionId, {
      suggestionId: item.suggestionId,
      score,
      matches: score >= threshold,
      explanation: item.explanation,
    });
  }

  const normalized: ThemeMatchResult[] = candidates.map((candidate) => {
    const found = resultMap.get(candidate.suggestionId);
    if (found) {
      return found;
    }
    return {
      suggestionId: candidate.suggestionId,
      score: 0,
      matches: false,
      explanation: "Not returned in model evaluation; review manually.",
    };
  });

  return normalized.sort((a, b) => b.score - a.score);
}

/**
 * Resolves whether a movie is included in the theme-curated roll pool after
 * applying the host's threshold and any per-suggestion manual overrides.
 */
export function isIncludedWithOverrides(params: {
  suggestionId: string;
  score: number;
  threshold: number;
  overrides: Readonly<Record<string, boolean | undefined>>;
}): boolean {
  const manual = params.overrides[params.suggestionId];
  if (typeof manual === "boolean") {
    return manual;
  }
  return params.score >= params.threshold;
}

export function resolveCuratedTmdbPool(params: {
  candidates: readonly ThemeCandidateMovie[];
  matches: readonly ThemeMatchResult[];
  threshold: number;
  overrides: Readonly<Record<string, boolean | undefined>>;
}): Set<number> {
  const scoreById = new Map(
    params.matches.map((match) => [match.suggestionId, match.score] as const)
  );
  const includedTmdbIds = new Set<number>();

  for (const candidate of params.candidates) {
    const score = scoreById.get(candidate.suggestionId) ?? 0;
    if (
      isIncludedWithOverrides({
        suggestionId: candidate.suggestionId,
        score,
        threshold: params.threshold,
        overrides: params.overrides,
      })
    ) {
      includedTmdbIds.add(candidate.tmdbId);
    }
  }

  return includedTmdbIds;
}
