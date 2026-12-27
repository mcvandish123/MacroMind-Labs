import type {
  ChampionCatalogItem,
  CritiquePick,
  CritiqueRequest,
  CritiqueRole,
  DraftActionKind,
  GameSide,
  OpponentActionRequest,
  OpponentActionResponse,
  PracticeGame,
  TeamId,
  TeamPools,
} from "@/services/api";

export const PRACTICE_ROLES: CritiqueRole[] = ["Top", "Jungle", "Mid", "Bot", "Support"];

/** Who makes a move: the person practising, or the AI rival. */
export type Drafter = "coach" | "rival";

export type Turn = { side: GameSide; kind: DraftActionKind };

/** One finished turn. Bans have no role, and a rival pick gets one from `withRivalRoles`. */
export type Move = {
  drafter: Drafter;
  kind: DraftActionKind;
  champion: { id: string; name: string };
  role: CritiqueRole | null;
  reason: string;
};

/** Everything a draft needs to know that does not change while it runs. */
export type DraftContext = {
  coachSide: GameSide;
  coachTeamId: string;
  rivalTeamId: string;
  gameNumber: number;
  bestOf: number | null;
  /** Null when a team has no recorded players. */
  coachPools: TeamPools | null;
  rivalPools: TeamPools | null;
  catalog: ChampionCatalogItem[];
};

function turns(kind: DraftActionKind, sides: string): Turn[] {
  return [...sides].map((side) => ({ side: side === "B" ? "blue" : "red", kind }));
}

/** Standard tournament draft order: 6 bans, 6 picks, 4 bans, 4 picks. */
export const DRAFT_TURNS: Turn[] = [
  ...turns("ban", "BRBRBR"),
  ...turns("pick", "BRRBBR"),
  ...turns("ban", "RBRB"),
  ...turns("pick", "RBBR"),
];

/** The turn being played, or null when the draft is finished. */
export function currentTurn(moves: Move[], coachSide: GameSide): (Turn & { drafter: Drafter }) | null {
  const turn = DRAFT_TURNS[moves.length];
  return turn ? { ...turn, drafter: turn.side === coachSide ? "coach" : "rival" } : null;
}

export function usedChampionIds(moves: Move[]): Set<string> {
  return new Set(moves.map((move) => move.champion.id));
}

export function openRoles(moves: Move[], drafter: Drafter): CritiqueRole[] {
  const filled = new Set(moves.filter((move) => move.drafter === drafter && move.kind === "pick").map((move) => move.role));
  return PRACTICE_ROLES.filter((role) => !filled.has(role));
}

/**
 * A suggestion for the coach: the most-played legal champion from real player pools. A pick looks
 * at the coach's own players; a ban targets the rival's. Only roles still open are considered.
 */
export function suggestMove(
  moves: Move[],
  context: DraftContext,
  kind: DraftActionKind,
  onlyRole: CritiqueRole | null = null,
): Move | null {
  const target: Drafter = kind === "pick" ? "coach" : "rival";
  const pools = target === "coach" ? context.coachPools : context.rivalPools;
  const used = usedChampionIds(moves);
  const roles = openRoles(moves, target).filter((role) => onlyRole === null || role === onlyRole);

  const options = (pools?.players ?? []).flatMap((player) => {
    const role = roles.find((candidate) => candidate === player.role);
    if (!role) return [];
    return player.champions
      .filter((record) => record.games > 0 && !used.has(record.champion_id))
      .map((record) => ({ player, record, role }));
  });
  options.sort((a, b) => b.record.games - a.record.games || a.record.name.localeCompare(b.record.name));

  const best = options[0];
  if (!best) return null;
  return {
    drafter: "coach",
    kind,
    champion: { id: best.record.champion_id, name: best.record.name },
    role: kind === "pick" ? best.role : null,
    reason: `${best.player.name} played ${best.record.name} in ${best.record.games} of ${best.player.games} recorded games.`,
  };
}

/** What `POST /ai-coach/opponent-action` needs for the rival's turn, or null when it is not the rival's turn. */
export function buildOpponentRequest(moves: Move[], context: DraftContext): OpponentActionRequest | null {
  const turn = currentTurn(moves, context.coachSide);
  if (turn?.drafter !== "rival") return null;
  // Team A is always blue here.
  const coach: TeamId = context.coachSide === "blue" ? "team_a" : "team_b";
  const rival: TeamId = coach === "team_a" ? "team_b" : "team_a";
  return {
    series: {
      blue_team: coach === "team_a" ? context.coachTeamId : context.rivalTeamId,
      red_team: coach === "team_a" ? context.rivalTeamId : context.coachTeamId,
      // The endpoint only accepts 3 or 5. The length makes no difference to Game 1.
      best_of: context.bestOf === 5 ? 5 : 3,
      fearless: true,
    },
    completed_games: [],
    draft: {
      game_number: context.gameNumber,
      branch: "main",
      actions: moves.map((move) => ({
        kind: move.kind,
        team_id: move.drafter === "coach" ? coach : rival,
        champion_id: move.champion.id,
        // Rival roles are our estimate, so the engine is left to work them out itself.
        role: move.drafter === "coach" ? move.role : null,
      })),
      team_sides: null,
    },
    team_id: rival,
    kind: turn.kind,
    team_grid_id: context.rivalTeamId,
    user_grid_id: context.coachTeamId,
  };
}

/** The endpoint's answer as a move. Throws a readable error when it gave no champion. */
export function toRivalMove(response: OpponentActionResponse, kind: DraftActionKind): Move {
  const { choice, message, status } = response;
  if (status === "rejected" || !choice) throw new Error(message ?? "The AI rival could not choose a champion.");
  return {
    drafter: "rival",
    kind,
    champion: { id: choice.champion_id, name: choice.name },
    role: null,
    reason: [...choice.reasons, message].filter(Boolean).join(" "),
  };
}

/**
 * Gives each rival pick its own role, because the endpoint does not return one. Uses the roles
 * the champion was recorded in, for the rival's players first and then the coach's.
 */
export function withRivalRoles(moves: Move[], context: DraftContext): Move[] {
  const picks = moves.filter((move) => move.drafter === "rival" && move.kind === "pick");
  const gamesIn = (pools: TeamPools | null, championId: string, role: CritiqueRole) =>
    (pools?.players ?? [])
      .filter((player) => player.role === role)
      .flatMap((player) => player.champions)
      .filter((record) => record.champion_id === championId)
      .reduce((total, record) => total + record.games, 0);
  // Fitting every pick matters most, then the rival's own games, then the coach's.
  const fit = (championId: string, role: CritiqueRole) => {
    const own = gamesIn(context.rivalPools, championId, role);
    const other = gamesIn(context.coachPools, championId, role);
    return own || other ? 1_000_000 + own * 1000 + other : 0;
  };

  let best: { score: number; roles: CritiqueRole[] } = { score: -1, roles: [] };
  function search(roles: CritiqueRole[], score: number) {
    if (roles.length === picks.length) {
      if (score > best.score) best = { score, roles };
      return;
    }
    for (const role of PRACTICE_ROLES) {
      if (!roles.includes(role)) search([...roles, role], score + fit(picks[roles.length].champion.id, role));
    }
  }
  search([], 0);
  return moves.map((move) => (picks.includes(move) ? { ...move, role: best.roles[picks.indexOf(move)] } : move));
}

/** Adds the coach's move. An illegal or out-of-turn move changes nothing. */
export function playCoachMove(moves: Move[], move: Move, context: DraftContext): Move[] {
  const turn = currentTurn(moves, context.coachSide);
  if (turn?.drafter !== "coach" || turn.kind !== move.kind) return moves;
  if (usedChampionIds(moves).has(move.champion.id)) return moves;
  if (move.kind === "pick" && (!move.role || !openRoles(moves, "coach").includes(move.role))) return moves;
  return [...moves, move];
}

/** Back to the coach's previous turn, removing the rival's replies too. */
export function undoCoachMove(moves: Move[]): Move[] {
  const last = moves.findLastIndex((move) => move.drafter === "coach");
  return last === -1 ? moves : moves.slice(0, last);
}

/** The finished draft in the shape `POST /ai-coach/critique` expects, or null if it is not finished. Rival picks need roles. */
export function buildCritiqueRequest(
  moves: Move[],
  game: Pick<PracticeGame, "game_id" | "game_number">,
  coachTeamId: string,
  rivalTeamId: string,
): CritiqueRequest | null {
  if (moves.length < DRAFT_TURNS.length) return null;
  const picks = (drafter: Drafter): CritiquePick[] =>
    moves.flatMap((move) =>
      move.drafter === drafter && move.kind === "pick" && move.role
        ? [{ champion_id: move.champion.id, role: move.role }]
        : [],
    );
  const bans = (drafter: Drafter): string[] =>
    moves.flatMap((move) => (move.drafter === drafter && move.kind === "ban" ? [move.champion.id] : []));
  return {
    game_id: game.game_id,
    game_number: game.game_number,
    coach_team_id: coachTeamId,
    opponent_team_id: rivalTeamId,
    coach_picks: picks("coach"),
    coach_bans: bans("coach"),
    opponent_picks: picks("rival"),
    opponent_bans: bans("rival"),
    // Only Game 1 can be drafted for now, and it has no earlier picks to lock.
    fearless_locked: [],
  };
}

/** The side a team had in this game; blue when the data does not say. */
export function sideOf(game: PracticeGame, teamId: string): GameSide {
  return game.red?.team_id === teamId ? "red" : "blue";
}
