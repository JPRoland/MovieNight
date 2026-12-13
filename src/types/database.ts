export type UserRole = "member" | "host";

export type SuggestionStatus = "active" | "watched" | "archived";

export type PollStatus = "draft" | "open" | "closed";

export interface Profile {
  id: string;
  discord_id: string;
  username: string;
  avatar_url: string | null;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

export interface Suggestion {
  id: string;
  tmdb_id: number;
  title: string;
  release_year: number | null;
  genres: string[];
  overview: string;
  poster_path: string | null;
  status: SuggestionStatus;
  suggested_by: string;
  watched_at: string | null;
  created_at: string;
}

export interface Poll {
  id: string;
  title: string;
  theme: string | null;
  status: PollStatus;
  created_by: string;
  closes_at: string | null;
  published_at: string | null;
  closed_at: string | null;
  created_at: string;
}

export interface PollOption {
  id: string;
  poll_id: string;
  suggestion_id: string | null;
  tmdb_id: number;
  title: string;
  release_year: number | null;
  genres: string[];
  overview: string;
  poster_path: string | null;
  position: number;
  is_winner: boolean;
}

export interface PollVote {
  id: string;
  poll_id: string;
  poll_option_id: string;
  user_id: string;
  created_at: string;
  updated_at: string;
}
