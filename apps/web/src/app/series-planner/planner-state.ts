import type {
  CompletedGame,
  DraftAction,
  DraftBranch,
  DraftState,
  PlannerDraft,
  PlannerDraftSnapshot,
  PlayerPool,
  Series,
  SeriesScore,
  TeamId,
} from "@/services/api";

export const DRAFT_ROLES = ["Top", "Jungle", "Mid", "Bot", "Support"] as const;
export type DraftRole = (typeof DRAFT_ROLES)[number];

export type PlannerSnapshot = {
  draft: DraftState;
  completedGames: CompletedGame[];
  score: SeriesScore;
};

export type ChampionAvailability = "available" | "banned" | "picked" | "fearless_locked";
export const SCENARIO_BRANCHES = ["scenario_a", "scenario_b", "scenario_c"] as const;
export type ScenarioBranch = (typeof SCENARIO_BRANCHES)[number];
export type ScenarioSnapshots = Record<ScenarioBranch, PlannerSnapshot | null>;

export function createEmptyDraft(gameNumber: number, branch: DraftBranch = "main"): DraftState {
  return {
    game_number: gameNumber,
    branch,
    actions: [],
    team_sides: null,
  };
}

export function createInitialSnapshot(): PlannerSnapshot {
  return {
    draft: createEmptyDraft(1),
    completedGames: [],
    score: { team_a: 0, team_b: 0 },
  };
}

export function restorePlannerSnapshot(snapshot: PlannerDraftSnapshot): PlannerSnapshot {
  const completedGames = snapshot.completed_games.map((game) => ({
    ...game,
    actions: game.actions.map((action) => ({ ...action })),
    team_sides: game.team_sides ? { ...game.team_sides } : null,
  }));
  const score = completedGames.reduce<SeriesScore>(
    (current, game) => ({ ...current, [game.winner]: current[game.winner] + 1 }),
    { team_a: 0, team_b: 0 },
  );
  return {
    draft: {
      ...snapshot.draft,
      actions: snapshot.draft.actions.map((action) => ({ ...action })),
      team_sides: snapshot.draft.team_sides ? { ...snapshot.draft.team_sides } : null,
    },
    completedGames,
    score,
  };
}

export function restoreIglRoles(saved: PlannerDraft["igl_roles"]): Record<TeamId, DraftRole | null> {
  const teamARole = saved?.team_a;
  const teamBRole = saved?.team_b;
  return {
    team_a: DRAFT_ROLES.includes(teamARole as DraftRole) ? (teamARole as DraftRole) : null,
    team_b: DRAFT_ROLES.includes(teamBRole as DraftRole) ? (teamBRole as DraftRole) : null,
  };
}

export function clonePlannerSnapshot(
  snapshot: PlannerSnapshot,
  branch: DraftBranch = snapshot.draft.branch,
): PlannerSnapshot {
  return {
    draft: {
      ...snapshot.draft,
      branch,
      actions: snapshot.draft.actions.map((action) => ({ ...action })),
      team_sides: snapshot.draft.team_sides ? { ...snapshot.draft.team_sides } : null,
    },
    completedGames: snapshot.completedGames.map((game) => ({
      ...game,
      actions: game.actions.map((action) => ({ ...action })),
      team_sides: game.team_sides ? { ...game.team_sides } : null,
    })),
    score: { ...snapshot.score },
  };
}

export function createEmptyScenarioSnapshots(): ScenarioSnapshots {
  return { scenario_a: null, scenario_b: null, scenario_c: null };
}

export function createScenarioSnapshotAtBoundary(
  snapshot: PlannerSnapshot,
  boundary: number,
  branch: ScenarioBranch,
): PlannerSnapshot {
  const actionCount = Number.isFinite(boundary)
    ? Math.max(0, Math.min(Math.trunc(boundary), snapshot.draft.actions.length))
    : 0;
  return clonePlannerSnapshot(
    {
      ...snapshot,
      draft: {
        ...snapshot.draft,
        actions: snapshot.draft.actions.slice(0, actionCount),
      },
    },
    branch,
  );
}

export function isCurrentDraftActionResponse(
  requestId: number,
  currentRequestId: number,
  revisionAtStart: number,
  currentRevision: number,
): boolean {
  return requestId === currentRequestId && revisionAtStart === currentRevision;
}

export function createSeriesConfig(series: Series) {
  return {
    blue_team: series.blue_team,
    red_team: series.red_team,
    best_of: series.best_of,
    fearless: series.fearless,
  };
}

export function getRolePick(draft: DraftState, teamId: TeamId, role: DraftRole): DraftAction | undefined {
  return draft.actions.find(
    (action) => action.kind === "pick" && action.team_id === teamId && action.role === role,
  );
}

export function getFearlessLockedChampions(completedGames: CompletedGame[]): string[] {
  return [
    ...new Set(
      completedGames.flatMap((game) =>
        game.actions
          .flatMap((action) =>
            action.kind === "pick" && action.champion_id ? [action.champion_id] : [],
          ),
      ),
    ),
  ];
}

export function getOverflowCount(totalCount: number, previewCount: number): number {
  return Math.max(0, Math.trunc(totalCount) - Math.max(0, Math.trunc(previewCount)));
}

/** Observed win rate across the champion games in this GRID player sample. */
export function getObservedWinRate(player: PlayerPool): number | null {
  const games = player.champions.reduce((total, champion) => total + champion.games, 0);
  if (games <= 0) return null;
  const wins = player.champions.reduce((total, champion) => total + champion.wins, 0);
  return wins / games;
}

/** Series team names are typed by hand: "Cloud9" should find GRID's "Cloud9 Kia", but only if nothing else fits. */
export function matchGridTeam(
  name: string,
  teams: { team_id: string; name: string | null }[],
): { team_id: string; name: string | null } | undefined {
  const wanted = name.trim().toLocaleLowerCase();
  if (!wanted) return undefined;
  const exact = teams.find((team) => team.name?.toLocaleLowerCase() === wanted);
  if (exact) return exact;
  const partial = teams.filter((team) => team.name?.toLocaleLowerCase().startsWith(wanted));
  return partial.length === 1 ? partial[0] : undefined;
}

const COMFORT_GAMES = 3;

/** Warn when a player may run out of comfort champions before a Fearless series ends. */
export function getPoolWarning(
  player: PlayerPool,
  hasPick: boolean,
  draft: DraftState,
  completedGames: CompletedGame[],
  fearless: boolean,
  bestOf: number,
): { level: "low" | "short"; comfortLeft: number; gamesToCover: number } | null {
  const tooFewGames = player.confidence === "insufficient_data" || player.confidence === "low";
  const gameRecorded = completedGames.some((game) => game.game_number === draft.game_number);
  if (!fearless || tooFewGames || gameRecorded) return null;

  const gamesToCover = bestOf - draft.game_number + (hasPick ? 0 : 1);
  if (gamesToCover <= 0) return null;

  const comfortChampions = player.champions.filter(({ games }) => games >= COMFORT_GAMES);
  if (
    !hasPick &&
    !comfortChampions.some(
      ({ champion_id }) => getChampionAvailability(champion_id, draft, completedGames, fearless) === "available",
    )
  ) {
    return { level: "short", comfortLeft: 0, gamesToCover: 1 };
  }

  // Picks lock a champion for the rest of the series; bans only matter in the final game.
  const availabilityDraft =
    draft.game_number === bestOf
      ? draft
      : { ...draft, actions: draft.actions.filter((action) => action.kind === "pick") };
  const comfortLeft = player.champions.filter(
    ({ champion_id, games }) =>
      games >= COMFORT_GAMES &&
      getChampionAvailability(champion_id, availabilityDraft, completedGames, fearless) === "available",
  ).length;
  if (comfortLeft > gamesToCover + 2) return null;
  return { level: comfortLeft < gamesToCover ? "short" : "low", comfortLeft, gamesToCover };
}

export function getTeamBans(draft: DraftState, teamId: TeamId): DraftAction[] {
  return draft.actions.filter((action) => action.kind === "ban" && action.team_id === teamId);
}

export function getTeamPickCount(draft: DraftState, teamId: TeamId): number {
  return draft.actions.filter((action) => action.kind === "pick" && action.team_id === teamId).length;
}

export function getTeamBanCount(draft: DraftState, teamId: TeamId): number {
  return draft.actions.filter((action) => action.kind === "ban" && action.team_id === teamId).length;
}

export function getChampionAvailability(
  championId: string,
  draft: DraftState,
  completedGames: CompletedGame[],
  fearless: boolean,
): ChampionAvailability {
  if (draft.actions.some((action) => action.kind === "ban" && action.champion_id === championId)) {
    return "banned";
  }
  if (draft.actions.some((action) => action.kind === "pick" && action.champion_id === championId)) {
    return "picked";
  }
  if (
    fearless &&
    completedGames.some((game) =>
      game.actions.some((action) => action.kind === "pick" && action.champion_id === championId),
    )
  ) {
    return "fearless_locked";
  }
  return "available";
}
