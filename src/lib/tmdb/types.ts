export interface TmdbMovieSearchResult {
  tmdbId: number;
  title: string;
  releaseYear: number | null;
  genres: string[];
  overview: string;
  posterPath: string | null;
}

export interface TmdbRawSearchMovie {
  id: number;
  title?: string;
  original_title?: string;
  release_date?: string | null;
  genre_ids?: number[];
  overview?: string | null;
  poster_path?: string | null;
}

export interface TmdbRawMovieDetails {
  id: number;
  title?: string;
  original_title?: string;
  release_date?: string | null;
  genres?: Array<{ id: number; name: string }>;
  overview?: string | null;
  poster_path?: string | null;
}
