export type UserRole = "member" | "host" | "admin";

export type SuggestionStatus = "active" | "watched" | "archived";

export type PollStatus = "draft" | "open" | "closed";

export interface Profile {
  id: string;
  discord_id: string;
  username: string;
  avatar_url: string | null;
  role: UserRole;
  is_banned: boolean;
  banned_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CommunitySettings {
  id: number;
  max_active_suggestions_per_user: number | null;
  exempt_staff_from_suggestion_limit: boolean;
  max_active_upvotes_per_user: number | null;
  resuggestion_cooldown_days: number;
  default_poll_duration_hours: number;
  min_poll_options: number;
  max_poll_options: number;
  default_ai_threshold: number;
  ai_matching_enabled: boolean;
  updated_by: string | null;
  updated_at: string;
}

export interface AdminAuditLog {
  id: string;
  actor_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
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
