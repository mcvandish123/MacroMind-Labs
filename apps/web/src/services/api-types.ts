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

export type ScoutingMatchupRequest = {
  team_a_id: string;
  team_b_id: string;
  game_number?: number;
  team_a_side?: ScoutingSide;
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
  rate_low: number;
  rate_high: number;
  sample_size: number;
  confidence: ScoutingConfidenceTier;
};

export type MatchupTeamSlice = {
  picks: ChampionObservation[];
  bans: ChampionObservation[];
  confidence: ScoutingConfidence;
  filter_matched_team_games: number;
};

export type MatchupTeamInsights = {
  team_id: string;
  team_name: string | null;
  side: ScoutingSide | null;
  context: MatchupTeamSlice;
  overall: MatchupTeamSlice;
  recent_confidence: ScoutingConfidence;
  context_fallback: boolean;
};

export type HeadToHead = {
  games: number;
  team_a_wins: number;
  team_b_wins: number;
  confidence: ScoutingConfidence;
};

export type ScoutingMatchup = {
  status: ScoutingDataStatus;
  game_number: number | null;
  team_a: MatchupTeamInsights;
  team_b: MatchupTeamInsights;
  head_to_head: HeadToHead;
  matchup_confidence: ScoutingConfidence;
  warnings: string[];
  methodology: string[];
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

export type SituationDimension = "side" | "game_number" | "series_standing";

export type SituationSlice = {
  key: string;
  label: string;
  filter_matched_team_games: number;
  complete_draft_games: number;
  picks: ChampionObservation[];
  bans: ChampionObservation[];
  confidence: ScoutingConfidence;
};

export type SituationGroup = {
  dimension: SituationDimension;
  slices: SituationSlice[];
  unknown_games: number;
};

export type ScoutingSituations = {
  status: ScoutingDataStatus;
  team_id: string;
  team_name: string | null;
  overall: SituationSlice;
  by_side: SituationGroup;
  by_game_number: SituationGroup;
  by_series_standing: SituationGroup;
  warnings: string[];
  methodology: string[];
};