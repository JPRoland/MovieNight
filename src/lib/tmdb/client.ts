import type {
  TmdbMovieSearchResult,
  TmdbRawMovieDetails,
  TmdbRawSearchMovie,
} from "@/lib/tmdb/types";

const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";

export const TMDB_MOVIE_GENRES: Record<number, string> = {
  28: "Action",
  12: "Adventure",
  16: "Animation",
  35: "Comedy",
  80: "Crime",
  99: "Documentary",
  18: "Drama",
  10751: "Family",
  14: "Fantasy",
  36: "History",
  27: "Horror",
  10402: "Music",
  9648: "Mystery",
  10749: "Romance",
  878: "Science Fiction",
  10770: "TV Movie",
  53: "Thriller",
  10752: "War",
  37: "Western",
};

export class TmdbError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "TmdbError";
    this.status = status;
  }
}

export function isTmdbConfigured(): boolean {
  return Boolean(
    process.env.TMDB_API_READ_TOKEN || process.env.TMDB_API_KEY
  );
}

function buildTmdbRequest(
  path: string,
  params: Record<string, string> = {}
): { url: string; headers: HeadersInit } {
  const readToken = process.env.TMDB_API_READ_TOKEN?.trim();
  const apiKey = process.env.TMDB_API_KEY?.trim();

  if (!readToken && !apiKey) {
    throw new TmdbError(
      "TMDB API credentials are not configured on the server.",
      503
    );
  }

  const url = new URL(`${TMDB_API_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (readToken) {
    headers.Authorization = `Bearer ${readToken}`;
  } else if (apiKey) {
    url.searchParams.set("api_key", apiKey);
  }

  return { url: url.toString(), headers };
}

export function parseReleaseYear(
  releaseDate: string | null | undefined
): number | null {
  if (!releaseDate) {
    return null;
  }
  const match = /^(\d{4})/.exec(releaseDate.trim());
  if (!match) {
    return null;
  }
  const year = Number.parseInt(match[1], 10);
  return Number.isFinite(year) ? year : null;
}

export function mapGenreIds(
  genreIds: number[] | undefined,
  genreLookup: Record<number, string> = TMDB_MOVIE_GENRES
): string[] {
  if (!genreIds || genreIds.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const genres: string[] = [];
  for (const id of genreIds) {
    const name = genreLookup[id];
    if (name && !seen.has(name)) {
      seen.add(name);
      genres.push(name);
    }
  }
  return genres;
}

export function normalizeTmdbSearchMovie(
  raw: TmdbRawSearchMovie,
  genreLookup: Record<number, string> = TMDB_MOVIE_GENRES
): TmdbMovieSearchResult {
  return {
    tmdbId: raw.id,
    title: (raw.title || raw.original_title || "Untitled").trim(),
    releaseYear: parseReleaseYear(raw.release_date),
    genres: mapGenreIds(raw.genre_ids, genreLookup),
    overview: (raw.overview ?? "").trim(),
    posterPath: raw.poster_path ?? null,
  };
}

export function normalizeTmdbMovieDetails(
  raw: TmdbRawMovieDetails
): TmdbMovieSearchResult {
  const genres = Array.from(
    new Set(
      (raw.genres ?? [])
        .map((genre) => genre.name.trim())
        .filter((name) => name.length > 0)
    )
  );

  return {
    tmdbId: raw.id,
    title: (raw.title || raw.original_title || "Untitled").trim(),
    releaseYear: parseReleaseYear(raw.release_date),
    genres,
    overview: (raw.overview ?? "").trim(),
    posterPath: raw.poster_path ?? null,
  };
}

export function getTmdbPosterUrl(
  posterPath: string | null,
  size: "w185" | "w342" | "w500" = "w342"
): string | null {
  if (!posterPath) {
    return null;
  }
  const normalizedPath = posterPath.startsWith("/")
    ? posterPath
    : `/${posterPath}`;
  return `${TMDB_IMAGE_BASE}/${size}${normalizedPath}`;
}

export async function searchTmdbMovies(
  query: string,
  page = 1
): Promise<TmdbMovieSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const { url, headers } = buildTmdbRequest("/search/movie", {
    query: trimmed,
    include_adult: "false",
    language: "en-US",
    page: String(page),
  });

  const response = await fetch(url, {
    headers,
    next: { revalidate: 300 },
  });

  if (!response.ok) {
    throw new TmdbError(
      `TMDB search failed with status ${response.status}.`,
      response.status >= 500 ? 502 : response.status
    );
  }

  const data = (await response.json()) as { results?: TmdbRawSearchMovie[] };
  return (data.results ?? [])
    .slice(0, 15)
    .map((movie) => normalizeTmdbSearchMovie(movie));
}

export async function getTmdbMovieDetails(
  tmdbId: number
): Promise<TmdbMovieSearchResult> {
  const { url, headers } = buildTmdbRequest(`/movie/${tmdbId}`, {
    language: "en-US",
  });

  const response = await fetch(url, {
    headers,
    next: { revalidate: 3600 },
  });

  if (response.status === 404) {
    throw new TmdbError("Movie not found on TMDB.", 404);
  }

  if (!response.ok) {
    throw new TmdbError(
      `TMDB movie lookup failed with status ${response.status}.`,
      response.status >= 500 ? 502 : response.status
    );
  }

  const data = (await response.json()) as TmdbRawMovieDetails;
  return normalizeTmdbMovieDetails(data);
}
