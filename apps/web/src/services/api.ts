import type {
  ScoutingConfidence,
  ScoutingConfidenceTier,
  ScoutingMatchup,
  ScoutingMatchupRequest,
  ScoutingReportRequestFilters,
  ScoutingReportResponse,
  ScoutingTeamsResponse,
} from "./api-types";

export type {
  ChampionObservation,
  FearlessFallbackAnalysis,
  HeadToHead,
  MatchupTeamInsights,
  MatchupTeamSlice,
  RecentChanges,
  RecentChampionChange,
  RecentChangesStatus,
  ScoutingConfidence,
  ScoutingConfidenceTier,
  ScoutingCoverage,
  ScoutingDataStatus,
  ScoutingMatchup,
  ScoutingMatchupRequest,
  ScoutingReportFilters,
  ScoutingReportRequestFilters,
  ScoutingReportResponse,
  ScoutingSampleCounts,
  ScoutingSide,
  ScoutingTeamOption,
  ScoutingTeamsResponse,
} from "./api-types";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export type Series = {
  id: number;
  blue_team: string;
  red_team: string;
  best_of: 3 | 5;
  fearless: boolean;
  team_a_grid_id: string | null;
  team_b_grid_id: string | null;
};

export type SeriesConfig = Omit<Series, "id" | "team_a_grid_id" | "team_b_grid_id">;

export type SeriesCreate = Omit<SeriesConfig, "fearless"> & { fearless?: boolean };

export type TeamId = "team_a" | "team_b";
export type GameSide = "blue" | "red";
export type DraftBranch = "main" | "scenario_a" | "scenario_b" | "scenario_c";
export type DraftActionKind = "pick" | "ban";

export type ChampionCatalogItem = {
  id: string;
  name: string;
  portrait_url: string | null;
  role: string | null;
};

export type ChampionCatalogResponse = {
  status: "available" | "empty" | "unavailable";
  champions: ChampionCatalogItem[];
  error_code: "missing_metadata" | null;
  message: string | null;
};

export type GridTeam = { team_id: string; name: string };

export type PlayerPool = {
  player_id: string;
  name: string;
  role: string | null;
  games: number;
  confidence: ScoutingConfidenceTier;
  champions: { champion_id: string; name: string; games: number; wins: number; last_played: string }[];
};

export type TeamPools = GridTeam & { lineup_date: string; players: PlayerPool[] };

export type DraftAction = {
  kind: DraftActionKind;
  team_id: TeamId;
  champion_id: string;
  role?: string | null;
  player_id?: string | null;
};

export type TeamSideAssignments = Record<TeamId, GameSide>;

export type DraftState = {
  game_number: number;
  branch: DraftBranch;
  actions: DraftAction[];
  team_sides: TeamSideAssignments | null;
};

export type CompletedGame = {
  game_number: number;
  winner: TeamId;
  actions: DraftAction[];
  team_sides: TeamSideAssignments | null;
};

export type PlannerDraftSnapshot = {
  completed_games: CompletedGame[];
  draft: DraftState;
};

export type PlannerDraft = {
  main: PlannerDraftSnapshot;
  scenario_a: PlannerDraftSnapshot | null;
  scenario_b: PlannerDraftSnapshot | null;
  scenario_c: PlannerDraftSnapshot | null;
};

export type SeriesGridTeams = {
  team_a_grid_id: string | null;
  team_b_grid_id: string | null;
};

export type SeriesScore = Record<TeamId, number>;

export type ScoutingSummaryNormalizeRequest = {
  series_id: number;
  branch: "main";
  completed_game: CompletedGame;
  score: SeriesScore;
  confidence: ScoutingConfidence;
};

export type ScoutingGameSummary = {
  series_id: number;
  game_number: number;
  completed_game: CompletedGame;
  score: SeriesScore;
  confidence: ScoutingConfidence;
};

export type DraftRejection = {
  code: string;
  message: string;
};

export type ActionValidationRequest = {
  series: SeriesConfig;
  completed_games: CompletedGame[];
  draft: DraftState;
  action: DraftAction;
};

export type ActionValidationResult =
  | { status: "accepted"; draft: DraftState }
  | { status: "rejected"; rejection: DraftRejection };

export type GameCompletionRequest = {
  series: SeriesConfig;
  completed_games: CompletedGame[];
  draft: DraftState;
  winner: TeamId;
};

export type GameCompletionResult =
  | {
      status: "completed";
      completed_game: CompletedGame;
      score: SeriesScore;
      fearless_locks: string[];
      next_game_number: number | null;
      series_finished: boolean;
    }
  | { status: "rejected"; rejection: DraftRejection };

// --- Series Setup ---

export type ScenarioStyle =
  | "balanced"
  | "early_aggression"
  | "scaling"
  | "objective_control"
  | "teamfight"
  | "split_push"
  | "vision_control";

export type MapRole = "top" | "jungle" | "mid" | "bot" | "support";
export type MapElementKind = "champion" | "ward";
export type ObjectiveName = "dragon" | "baron";

export type SeriesSetupCreate = SeriesCreate & {
  team_a_style?: ScenarioStyle;
  team_b_style?: ScenarioStyle;
};

export type SeriesSetup = Series & {
  team_a_style: ScenarioStyle;
  team_b_style: ScenarioStyle;
  created_at: string;
  updated_at: string;
  scenario_count: number;
};

export type SeriesSetupUpdate = Partial<SeriesSetupCreate>;

/** Minimap point in percent, origin top-left. Team A (blue) base is bottom-left. */
export type MapPoint = { x: number; y: number };

export type MapElement = {
  id: string;
  kind: MapElementKind;
  team: TeamId;
  role: MapRole | null;
  label?: string | null;
  position: MapPoint;
  path: MapPoint[];
};

export type RunEvent = {
  tick: number;
  type: "fight" | "standoff" | "objective";
  winner: TeamId | null;
  objective: ObjectiveName | null;
  participants: string[];
  eliminated: string[];
  position: MapPoint;
  description: string;
};

export type RunFrame = {
  tick: number;
  positions: { element_id: string; x: number; y: number; alive: boolean }[];
};

export type TeamRunScore = { kills: number; objectives: ObjectiveName[]; points: number };

export type ScenarioRunResult = {
  outcome: TeamId | "even" | "no_action";
  headline: string;
  summary: string;
  team_a: TeamRunScore;
  team_b: TeamRunScore;
  team_a_style: ScenarioStyle;
  team_b_style: ScenarioStyle;
  duration_ticks: number;
  truncated: boolean;
  events: RunEvent[];
  frames: RunFrame[];
  used_unsaved_elements: boolean;
  ran_at: string;
  disclaimer: string;
};

export type MapScenario = {
  id: number;
  series_id: number;
  name: string;
  elements: MapElement[];
  team_a_style: ScenarioStyle | null;
  team_b_style: ScenarioStyle | null;
  notes: string;
  saved_at: string | null;
  last_result: ScenarioRunResult | null;
  created_at: string;
  updated_at: string;
};

export type ScenarioSaveBody = {
  name: string;
  elements: MapElement[];
  team_a_style?: ScenarioStyle | null;
  team_b_style?: ScenarioStyle | null;
};

export type MapLayout = {
  width: number;
  height: number;
  origin: "top_left";
  team_a_base: MapPoint;
  team_b_base: MapPoint;
  objectives: { name: ObjectiveName; position: MapPoint; points: number }[];
  engage_radius: number;
  ward_radius: number;
  objective_radius: number;
  speed_per_tick: number;
  styles: ScenarioStyle[];
};

export type PlannerHandoff = {
  series_id: number;
  series: SeriesConfig;
  team_names: Record<TeamId, string>;
  team_styles: Record<TeamId, ScenarioStyle>;
  saved_scenarios: MapScenario[];
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    throw new Error(`API ${res.status}: ${await res.text()}`);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<{ status: string }>("/health"),
  createSeries: (body: SeriesCreate) =>
    request<Series>("/series", { method: "POST", body: JSON.stringify(body) }),
  getSeries: (id: number) => request<Series>(`/series/${id}`),
  getPlannerDraft: (seriesId: number) => request<PlannerDraft | null>(`/series/${seriesId}/draft`),
  savePlannerDraft: (seriesId: number, body: PlannerDraft) =>
    request<PlannerDraft>(`/series/${seriesId}/draft`, { method: "PUT", body: JSON.stringify(body) }),
  setSeriesGridTeams: (seriesId: number, body: SeriesGridTeams) =>
    request<Series>(`/series/${seriesId}/grid-teams`, { method: "PUT", body: JSON.stringify(body) }),
  // Series Setup
  createSeriesSetup: (body: SeriesSetupCreate) =>
    request<SeriesSetup>("/series", { method: "POST", body: JSON.stringify(body) }),
  getSeriesSetup: (id: number) => request<SeriesSetup>(`/series/${id}`),
  updateSeriesSetup: (id: number, body: SeriesSetupUpdate) =>
    request<SeriesSetup>(`/series/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  getMapLayout: () => request<MapLayout>("/series/map-layout"),
  listScenarios: (seriesId: number) => request<MapScenario[]>(`/series/${seriesId}/scenarios`),
  createScenario: (seriesId: number, body: { name?: string } = {}) =>
    request<MapScenario>(`/series/${seriesId}/scenarios`, { method: "POST", body: JSON.stringify(body) }),
  saveScenario: (seriesId: number, scenarioId: number, body: ScenarioSaveBody) =>
    request<MapScenario>(`/series/${seriesId}/scenarios/${scenarioId}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  deleteScenario: (seriesId: number, scenarioId: number) =>
    request<void>(`/series/${seriesId}/scenarios/${scenarioId}`, { method: "DELETE" }),
  updateScenarioNotes: (seriesId: number, scenarioId: number, notes: string) =>
    request<MapScenario>(`/series/${seriesId}/scenarios/${scenarioId}/notes`, {
      method: "PUT",
      body: JSON.stringify({ notes }),
    }),
  runScenario: (seriesId: number, scenarioId: number, unsavedElements?: MapElement[]) =>
    request<ScenarioRunResult>(`/series/${seriesId}/scenarios/${scenarioId}/run`, {
      method: "POST",
      body: JSON.stringify(unsavedElements ? { elements: unsavedElements } : {}),
    }),
  getPlannerHandoff: (seriesId: number) => request<PlannerHandoff>(`/series/${seriesId}/planner-handoff`),
  getScoutingTeams: () => request<ScoutingTeamsResponse>("/scouting/teams"),
  getScoutingReport: (teamId: string, filters: ScoutingReportRequestFilters = {}) => {
    const params = new URLSearchParams({ team_id: teamId });
    if (filters.side) params.set("side", filters.side);
    if (filters.game_number !== undefined) params.set("game_number", String(filters.game_number));
    if (filters.score_before) params.set("score_before", filters.score_before);
    return request<ScoutingReportResponse>(`/scouting/report?${params.toString()}`);
  },
  getScoutingMatchup: (filters: ScoutingMatchupRequest) => {
    const params = new URLSearchParams({
      team_a_id: filters.team_a_id,
      team_b_id: filters.team_b_id,
    });
    if (filters.game_number !== undefined) params.set("game_number", String(filters.game_number));
    if (filters.team_a_side) params.set("team_a_side", filters.team_a_side);
    return request<ScoutingMatchup>(`/scouting/matchup?${params.toString()}`);
  },
  normalizeScoutingSummary: (body: ScoutingSummaryNormalizeRequest) =>
    request<ScoutingGameSummary>("/scouting/summaries/normalize", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getChampions: () => request<ChampionCatalogResponse>("/champions"),
  getGridTeams: () => request<GridTeam[]>("/teams"),
  getTeamPools: (teamId: string) => request<TeamPools>(`/teams/${encodeURIComponent(teamId)}/pools`),
  validatePlannerAction: (body: ActionValidationRequest) =>
    request<ActionValidationResult>("/planner/validate-action", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  completePlannerGame: (body: GameCompletionRequest) =>
    request<GameCompletionResult>("/planner/complete-game", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
