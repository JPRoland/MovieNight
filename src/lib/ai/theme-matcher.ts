import { GoogleGenAI, Type } from "@google/genai";
import {
  DEFAULT_THEME_MATCH_THRESHOLD,
  normalizeAiThemeMatches,
  ThemeMatchError,
  type ThemeCandidateMovie,
  type ThemeMatchResult,
} from "@/lib/ai/theme-types";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const BATCH_SIZE = 35;

const THEME_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          suggestionId: { type: Type.STRING },
          score: { type: Type.INTEGER },
          explanation: { type: Type.STRING },
        },
        required: ["suggestionId", "score", "explanation"],
      },
    },
  },
  required: ["results"],
};

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

async function evaluateBatch(params: {
  client: GoogleGenAI;
  model: string;
  theme: string;
  candidates: readonly ThemeCandidateMovie[];
  threshold: number;
}): Promise<ThemeMatchResult[]> {
  const moviePayload = params.candidates.map((movie) => ({
    suggestionId: movie.suggestionId,
    title: movie.title,
    releaseYear: movie.releaseYear,
    genres: movie.genres,
    overview: movie.overview.slice(0, 450),
  }));

  const response = await params.client.models.generateContent({
    model: params.model,
    contents: JSON.stringify({
      theme: params.theme,
      movies: moviePayload,
    }),
    config: {
      systemInstruction: [
        "You evaluate movie suggestions for a Discord community movie night against a host's theme.",
        "For every movie provided, return an integer relevance score from 0 to 100 and a brief 1-sentence explanation.",
        "Scoring guide: 80-100 = strong direct match; 60-79 = solid thematic fit; 30-59 = weak or tangential connection; 0-29 = poor match.",
        "Base your evaluation strictly on the movie's title, release year, genres, and overview. Preserve the exact suggestionId.",
      ].join(" "),
      temperature: 0.2,
      responseMimeType: "application/json",
      responseSchema: THEME_RESPONSE_SCHEMA,
    },
  });

  const content = response.text;
  if (!content) {
    throw new ThemeMatchError("Gemini returned an empty response.", 502);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(content);
  } catch {
    throw new ThemeMatchError("Gemini returned non-JSON output.", 502);
  }

  return normalizeAiThemeMatches(
    parsedJson,
    params.candidates,
    params.threshold
  );
}

export async function evaluateMoviesAgainstTheme(params: {
  theme: string;
  candidates: readonly ThemeCandidateMovie[];
  threshold?: number;
}): Promise<ThemeMatchResult[]> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new ThemeMatchError(
      "GEMINI_API_KEY is not configured on the server.",
      503
    );
  }

  if (params.candidates.length === 0) {
    return [];
  }

  const threshold = params.threshold ?? DEFAULT_THEME_MATCH_THRESHOLD;
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const client = new GoogleGenAI({ apiKey });

  const allResults: ThemeMatchResult[] = [];
  for (let i = 0; i < params.candidates.length; i += BATCH_SIZE) {
    const batch = params.candidates.slice(i, i + BATCH_SIZE);
    const batchResults = await evaluateBatch({
      client,
      model,
      theme: params.theme,
      candidates: batch,
      threshold,
    });
    allResults.push(...batchResults);
  }

  return allResults.sort((a, b) => b.score - a.score);
}
