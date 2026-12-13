import { describe, expect, it } from "vitest";
import {
  getTmdbPosterUrl,
  mapGenreIds,
  normalizeTmdbMovieDetails,
  normalizeTmdbSearchMovie,
  parseReleaseYear,
} from "./client";

describe("parseReleaseYear", () => {
  it("extracts the four-digit year from ISO release dates", () => {
    expect(parseReleaseYear("2001-07-20")).toBe(2001);
    expect(parseReleaseYear("1982-06-25")).toBe(1982);
  });

  it("returns null for empty or invalid dates", () => {
    expect(parseReleaseYear(null)).toBeNull();
    expect(parseReleaseYear("")).toBeNull();
    expect(parseReleaseYear("unknown")).toBeNull();
  });
});

describe("mapGenreIds", () => {
  it("maps known TMDB genre IDs and skips unknown or duplicate IDs", () => {
    expect(mapGenreIds([16, 14, 16, 999999])).toEqual(["Animation", "Fantasy"]);
    expect(mapGenreIds(undefined)).toEqual([]);
  });
});

describe("normalizeTmdbSearchMovie", () => {
  it("normalizes TMDB search payloads cleanly", () => {
    const movie = normalizeTmdbSearchMovie({
      id: 129,
      title: "Spirited Away",
      release_date: "2001-07-20",
      genre_ids: [16, 10751, 14],
      overview: "  A young girl wanders into a world ruled by gods.  ",
      poster_path: "/39wmItIWsg5sZMyRUHLkWBcuVCM.jpg",
    });

    expect(movie).toEqual({
      tmdbId: 129,
      title: "Spirited Away",
      releaseYear: 2001,
      genres: ["Animation", "Family", "Fantasy"],
      overview: "A young girl wanders into a world ruled by gods.",
      posterPath: "/39wmItIWsg5sZMyRUHLkWBcuVCM.jpg",
    });
  });

  it("falls back to original_title when title is missing", () => {
    const movie = normalizeTmdbSearchMovie({
      id: 42,
      original_title: "Original Film",
    });
    expect(movie.title).toBe("Original Film");
    expect(movie.genres).toEqual([]);
    expect(movie.posterPath).toBeNull();
  });
});

describe("normalizeTmdbMovieDetails", () => {
  it("normalizes full TMDB movie details with deduplicated genres", () => {
    const movie = normalizeTmdbMovieDetails({
      id: 78,
      title: "Blade Runner",
      release_date: "1982-06-25",
      genres: [
        { id: 878, name: "Science Fiction" },
        { id: 18, name: "Drama" },
        { id: 878, name: "Science Fiction" },
      ],
      overview: "Replicants in 2019 Los Angeles.",
      poster_path: "/63N9uy8nd9j7Eog2axPQ8lbr3Wj.jpg",
    });

    expect(movie).toEqual({
      tmdbId: 78,
      title: "Blade Runner",
      releaseYear: 1982,
      genres: ["Science Fiction", "Drama"],
      overview: "Replicants in 2019 Los Angeles.",
      posterPath: "/63N9uy8nd9j7Eog2axPQ8lbr3Wj.jpg",
    });
  });
});

describe("getTmdbPosterUrl", () => {
  it("builds full TMDB poster URLs and handles null paths", () => {
    expect(getTmdbPosterUrl("/abc.jpg")).toBe(
      "https://image.tmdb.org/t/p/w342/abc.jpg"
    );
    expect(getTmdbPosterUrl("abc.jpg", "w185")).toBe(
      "https://image.tmdb.org/t/p/w185/abc.jpg"
    );
    expect(getTmdbPosterUrl(null)).toBeNull();
  });
});
