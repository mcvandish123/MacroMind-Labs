export type ScoutingSide = "blue" | "red";
export type ScoutingDataStatus = "available" | "partial" | "unavailable" | "empty";
export type ScoutingConfidenceTier = "insufficient_data" | "low" | "medium" | "high";
export type RecentChangesStatus = "available" | "insufficient_data" | "unavailable";

export type ScoutingTeamOption = {
  team_id: string;
  name: string | null;
  series_count: number;
};

export type ScoutingTeamsResponse = {
  status: ScoutingDataStatus;
  teams: ScoutingTeamOption[];
  indexed_series: number;
  series_with_valid_sessions: number;
  partial_series: number;
  unavailable_series: number;
  warnings: string[];
  message: string | null;
};

export type ScoutingReportRequestFilters = {
  side?: ScoutingSide;
  game_number?: number;
  score_before?: string;
};

export type ScoutingReportFilters = {
  side: ScoutingSide | null;
  game_number: number | null;
  score_before: string | null;
};

export type ScoutingConfidence = {
  tier: ScoutingConfidenceTier;
  sample_size: number;
  methodology: string;
};

export type ChampionObservation = {
  champion_id: string;
  champion_name: string | null;
  count: number;
  denominator: number;
  rate: number;
  sample_size: number;
  confidence: ScoutingConfidenceTier;
};

export type ScoutingSampleCounts = {
  team_games_considered: number;
  filter_matched_team_games: number;
  pick_denominator: number;
  ban_denominator: number;
};

export type ScoutingCoverage = {
  indexed_series: number;
  series_with_valid_sessions: number;
  unavailable_series: number;
  partial_series: number;
  complete_draft_games: number;
  partial_draft_games: number;
  missing_draft_games: number;
  games_without_dates: number;
  games_without_side: number;
  games_without_pre_game_score: number;
};

export type RecentChampionChange = {
  kind: "pick" | "ban";
  champion_id: string;
  champion_name: string | null;
  recent_count: number;
  previous_count: number;
  recent_games: number;
  previous_games: number;
  recent_rate: number;
  previous_rate: number;
  rate_delta: number;
};

export type RecentChanges = {
  status: RecentChangesStatus;
  recent_games: number;
  previous_games: number;
  recent_start: string | null;
  recent_end: string | null;
  previous_start: string | null;
  previous_end: string | null;
  items: RecentChampionChange[];
  message: string | null;
};

export type FearlessFallbackAnalysis = {
  status: "unsupported";
  message: string;
};

export type ScoutingReportResponse = {
  status: ScoutingDataStatus;
  team_id: string;
  team_name: string | null;
  filters: ScoutingReportFilters;
  picks: ChampionObservation[];
  bans: ChampionObservation[];
  samples: ScoutingSampleCounts;
  coverage: ScoutingCoverage;
  pick_confidence: ScoutingConfidence;
  ban_confidence: ScoutingConfidence;
  recent_changes: RecentChanges;
  fearless_fallback: FearlessFallbackAnalysis;
  unsupported_fields: string[];
  warnings: string[];
  methodology: string[];
};