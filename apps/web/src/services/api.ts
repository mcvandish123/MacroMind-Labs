const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export type Series = {
  id: number;
  blue_team: string;
  red_team: string;
  best_of: 3 | 5;
  fearless: boolean;
};

export type SeriesConfig = Omit<Series, "id">;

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
  error_code: "missing_metadata" | "invalid_metadata" | null;
  message: string | null;
};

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

export type SeriesScore = Record<TeamId, number>;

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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    throw new Error(`API ${res.status}: ${await res.text()}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<{ status: string }>("/health"),
  createSeries: (body: SeriesCreate) =>
    request<Series>("/series", { method: "POST", body: JSON.stringify(body) }),
  getSeries: (id: number) => request<Series>(`/series/${id}`),
  getChampions: () => request<ChampionCatalogResponse>("/champions"),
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
