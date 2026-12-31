import type {
  ChatDraftAction,
  ChatRequest,
  ChampionCatalogItem,
  CompletedGame,
  CritiquePick,
  CritiqueRequest,
  CritiqueRole,
  DraftActionKind,
  GameSide,
  OpponentActionRequest,
  OpponentActionResponse,
  PracticeGame,
  PracticeSeries,
  TeamId,
  TeamPools,
} from "@/services/api";

export const PRACTICE_ROLES: CritiqueRole[] = ["Top", "Jungle", "Mid", "Bot", "Support"];
const PICKS_PER_GAME = 10;

/** Who makes a move: the person practising, or the AI rival. */
export type Drafter = "coach" | "rival";

export type Turn = { side: GameSide; kind: DraftActionKind };

export type Champion = { id: string; name: string };

/** One finished turn. */
export type Move = {
  drafter: Drafter;
  kind: DraftActionKind;
  champion: Champion;
  /** The role the coach chose, for their own pick or a rival pick. `teamPicks` adds the estimates. */
  role: CritiqueRole | null;
  /** The backend's estimate for a rival pick. Null when the role is unclear. */
  estimatedRole?: CritiqueRole | null;
  reason: string;
  /** The rival chose from very few recorded games. */
  limited?: boolean;
  /** The coach made this move for the rival. */
  chosenByCoach?: boolean;
};

/** One earlier game of the match: the picks it locks, and what the data does not know about it. */
export type EarlierGame = { gameNumber: number; picks: Champion[]; gap: string | null };

/** A champion picked in two games of the match. */
export type RepeatedPick = { name: string; gameNumbers: [number, number] };

/** Everything a draft needs to know that does not change while it runs. */
export type DraftContext = {
  coachSide: GameSide;
  coachTeamId: string;
  rivalTeamId: string;
  /** The recorded game being practised. */
  game: PracticeGame;
  bestOf: number | null;
  /** The match's recorded games before this one. */
  completedGames: PracticeGame[];
  /** Every game number before this one, also when the data has no such game. */
  earlierGames: EarlierGame[];
  /** Set when the match was not Fearless. Then nothing is locked. */
  repeatedPick: RepeatedPick | null;
  lockedIds: Set<string>;
  catalog: ChampionCatalogItem[];
};

/** Null for a team without recorded players, or while its data is loading. */
export type PlayerData = { coach: TeamPools | null; rival: TeamPools | null };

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

/** The champions both teams picked in a recorded game. */
function recordedPicks(game: PracticeGame): Champion[] {
  return game.draft.flatMap((action) =>
    action.kind === "pick" && action.champion_id
      ? [{ id: action.champion_id, name: action.champion_name ?? action.champion_id }]
      : [],
  );
}

/**
 * GRID does not record whether a match was Fearless. A champion picked in two of its games proves
 * that it was not.
 */
function findRepeatedPick(games: PracticeGame[]): RepeatedPick | null {
  const firstGame = new Map<string, PracticeGame>();
  for (const game of games) {
    for (const { id, name } of recordedPicks(game)) {
      const first = firstGame.get(id);
      if (first && first !== game) return { name, gameNumbers: [first.game_number, game.game_number] };
      firstGame.set(id, game);
    }
  }
  return null;
}

function earlierGame(games: PracticeGame[], gameNumber: number): EarlierGame {
  const game = games.find((item) => item.game_number === gameNumber);
  const picks = game ? recordedPicks(game) : [];
  const gap = !game
    ? "This game is missing from the data, so its picks can't be locked."
    : picks.length === 0
      ? "No picks are recorded for this game, so none can be locked."
      : picks.length < PICKS_PER_GAME
        ? `Only ${picks.length} of ${PICKS_PER_GAME} picks are recorded. The others can't be locked.`
        : null;
  return { gameNumber, picks, gap };
}

/** `games` are all recorded games of the match, in order, with the selected `game` among them. */
export function createContext(
  series: Pick<PracticeSeries, "best_of" | "team_a" | "team_b">,
  games: PracticeGame[],
  game: PracticeGame,
  coachTeamId: string,
  catalog: ChampionCatalogItem[],
): DraftContext {
  const repeatedPick = findRepeatedPick(games);
  const completedGames = games.filter((item) => item.game_number < game.game_number);
  return {
    coachSide: sideOf(game, coachTeamId),
    coachTeamId,
    rivalTeamId: series.team_a.team_id === coachTeamId ? series.team_b.team_id : series.team_a.team_id,
    game,
    bestOf: series.best_of,
    completedGames,
    earlierGames: Array.from({ length: game.game_number - 1 }, (_, index) => earlierGame(games, index + 1)),
    repeatedPick,
    lockedIds: new Set(repeatedPick ? [] : completedGames.flatMap(recordedPicks).map((champion) => champion.id)),
    catalog,
  };
}

/** The turn being played, or null when the draft is finished. */
export function currentTurn(moves: Move[], coachSide: GameSide): (Turn & { drafter: Drafter }) | null {
  const turn = DRAFT_TURNS[moves.length];
  return turn ? { ...turn, drafter: turn.side === coachSide ? "coach" : "rival" } : null;
}

/** Champions nobody can pick or ban any more: used in this draft, or locked by an earlier game. */
export function unavailableChampionIds(moves: Move[], context: DraftContext): Set<string> {
  return new Set([...context.lockedIds, ...moves.map((move) => move.champion.id)]);
}

/**
 * A team's picks with the best-known role of each, or null when it is unclear. A role the coach set
 * comes first, then the backend's estimates in pick order. Two picks never share a role.
 */
export function teamPicks(moves: Move[], drafter: Drafter): Move[] {
  const picks = moves.filter((move) => move.drafter === drafter && move.kind === "pick");
  const roles = picks.map((pick) => pick.role);
  picks.forEach(({ estimatedRole }, index) => {
    if (!roles[index] && estimatedRole && !roles.includes(estimatedRole)) roles[index] = estimatedRole;
  });
  // With five picks and four known roles, the last role is certain.
  const open = PRACTICE_ROLES.filter((role) => !roles.includes(role));
  if (picks.length === PRACTICE_ROLES.length && open.length === 1) roles[roles.indexOf(null)] = open[0];
  return picks.map((pick, index) => ({ ...pick, role: roles[index] }));
}

export function openRoles(moves: Move[], drafter: Drafter): CritiqueRole[] {
  const picks = teamPicks(moves, drafter);
  return PRACTICE_ROLES.filter((role) => !picks.some((pick) => pick.role === role));
}

/** Sets a rival pick's role by hand. Another pick the coach gave this role loses it. */
export function setRivalRole(moves: Move[], championId: string, role: CritiqueRole): Move[] {
  return moves.map((move) => {
    if (move.drafter !== "rival" || move.kind !== "pick") return move;
    if (move.champion.id === championId) return { ...move, role, estimatedRole: null };
    return move.role === role ? { ...move, role: null } : move;
  });
}

/** The first rival pick whose role the coach still has to set before the critique. */
export function pickWithoutRole(moves: Move[]): Move | null {
  return teamPicks(moves, "rival").find((pick) => !pick.role) ?? null;
}

/**
 * A suggestion for the coach: the most-played legal champion from real player pools. A pick looks
 * at the coach's own players; a ban targets the rival's. Only roles still open are considered.
 */
export function suggestMove(
  moves: Move[],
  context: DraftContext,
  players: PlayerData,
  kind: DraftActionKind,
  onlyRole: CritiqueRole | null = null,
): Move | null {
  const target: Drafter = kind === "pick" ? "coach" : "rival";
  const unavailable = unavailableChampionIds(moves, context);
  const roles = openRoles(moves, target).filter((role) => onlyRole === null || role === onlyRole);

  const options = (players[target]?.players ?? []).flatMap((player) => {
    const role = roles.find((candidate) => candidate === player.role);
    if (!role) return [];
    return player.champions
      .filter((record) => record.games > 0 && !unavailable.has(record.champion_id))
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

/** The earlier games in the endpoint's shape. Teams are matched by ID, because they change sides. */
function buildCompletedGames(context: DraftContext, coach: TeamId, rival: TeamId): CompletedGame[] {
  const winners = context.completedGames.map(({ winner_team_id }): TeamId | null =>
    winner_team_id === context.coachTeamId ? coach : winner_team_id === context.rivalTeamId ? rival : null,
  );
  const wins = (team: TeamId) => winners.filter((winner) => winner === team).length;
  // The endpoint needs a winner, but does not use it to choose. An unknown one goes to the team with
  // fewer wins, so the match does not look finished before this game.
  winners.forEach((winner, index) => {
    if (!winner) winners[index] = wins(coach) > wins(rival) ? rival : coach;
  });
  return context.completedGames.map((game, index) => ({
    game_number: game.game_number,
    winner: winners[index] ?? coach,
    actions: game.draft.flatMap((action) =>
      action.champion_id
        ? [
            {
              kind: action.kind,
              team_id: action.team_id === context.coachTeamId ? coach : rival,
              champion_id: action.champion_id,
              role: null,
            },
          ]
        : [],
    ),
    team_sides: null,
  }));
}

/** What `POST /ai-coach/opponent-action` needs for the rival's turn, or null when it is not the rival's turn. */
export function buildOpponentRequest(moves: Move[], context: DraftContext): OpponentActionRequest | null {
  const turn = currentTurn(moves, context.coachSide);
  if (turn?.drafter !== "rival") return null;
  // Team A is always blue here.
  const coach: TeamId = context.coachSide === "blue" ? "team_a" : "team_b";
  const rival: TeamId = coach === "team_a" ? "team_b" : "team_a";
  const gameNumber = context.game.game_number;
  return {
    series: {
      blue_team: coach === "team_a" ? context.coachTeamId : context.rivalTeamId,
      red_team: coach === "team_a" ? context.rivalTeamId : context.coachTeamId,
      // The endpoint only accepts 3 or 5, and the data can be null or wrong.
      best_of: context.bestOf === 3 && gameNumber <= 3 ? 3 : 5,
      fearless: !context.repeatedPick,
    },
    completed_games: buildCompletedGames(context, coach, rival),
    draft: {
      game_number: gameNumber,
      branch: "main",
      actions: moves.map((move) => ({
        kind: move.kind,
        team_id: move.drafter === "coach" ? coach : rival,
        champion_id: move.champion.id,
        // Only roles the coach set. The engine works out the rival's other roles itself.
        role: move.role,
      })),
      team_sides: null,
    },
    team_id: rival,
    kind: turn.kind,
    team_grid_id: context.rivalTeamId,
    user_grid_id: context.coachTeamId,
    before_game_id: context.game.game_id,
  };
}

/** One chat request with the current draft snapshot, or null when its inputs are invalid. */
export function buildChatRequest(
  question: string,
  moves: Move[],
  context: DraftContext | null,
  opponentTeamId: string | null = context?.rivalTeamId ?? null,
): ChatRequest | null {
  const trimmedQuestion = question.trim();
  const selectedOpponentId = context?.rivalTeamId ?? opponentTeamId;
  if (
    !selectedOpponentId?.trim() ||
    (!context && moves.length > 0) ||
    !trimmedQuestion ||
    question.length > 500 ||
    moves.length > 20
  ) {
    return null;
  }

  let currentDraft: ChatDraftAction[] = [];
  if (context) {
    const coach: TeamId = context.coachSide === "blue" ? "team_a" : "team_b";
    const rival: TeamId = coach === "team_a" ? "team_b" : "team_a";
    const rolesByPick = new Map<string, CritiqueRole>();
    for (const drafter of ["coach", "rival"] as const) {
      for (const { champion, role } of teamPicks(moves, drafter)) {
        if (role) rolesByPick.set(`${drafter}:${champion.id}`, role);
      }
    }

    currentDraft = moves.map((move) => {
      const action: ChatDraftAction = {
        kind: move.kind,
        team_id: move.drafter === "coach" ? coach : rival,
        champion_id: move.champion.id,
      };
      if (move.kind === "pick") {
        const role = rolesByPick.get(`${move.drafter}:${move.champion.id}`);
        if (role) action.role = role;
      }
      return action;
    });
  }

  return {
    question: trimmedQuestion,
    opponent_team_id: selectedOpponentId,
    current_draft: currentDraft,
  };
}

/** The endpoint's answer as a move, or null when the rival has no move. */
export function toRivalMove(response: OpponentActionResponse, kind: DraftActionKind): Move | null {
  const { choice, message, status } = response;
  if (status === "rejected" || !choice) return null;
  return {
    drafter: "rival",
    kind,
    champion: { id: choice.champion_id, name: choice.name },
    role: null,
    estimatedRole: kind === "pick" ? choice.estimated_role : null,
    reason: [...choice.reasons, message].filter(Boolean).join(" "),
    limited: status === "limited",
  };
}

/** Adds the coach's move. An illegal or out-of-turn move changes nothing. */
export function playCoachMove(moves: Move[], move: Move, context: DraftContext): Move[] {
  const turn = currentTurn(moves, context.coachSide);
  if (turn?.drafter !== "coach" || turn.kind !== move.kind) return moves;
  if (unavailableChampionIds(moves, context).has(move.champion.id)) return moves;
  if (move.kind === "pick" && (!move.role || !openRoles(moves, "coach").includes(move.role))) return moves;
  return [...moves, move];
}

/** Adds the champion the coach chose for a rival that has no move. An illegal choice changes nothing. */
export function playForRival(moves: Move[], champion: Champion, context: DraftContext): Move[] {
  const turn = currentTurn(moves, context.coachSide);
  if (turn?.drafter !== "rival" || unavailableChampionIds(moves, context).has(champion.id)) return moves;
  const move: Move = { drafter: "rival", kind: turn.kind, champion, role: null, reason: "", chosenByCoach: true };
  return [...moves, move];
}

/** Back to the coach's last choice, for their own team or for the rival, removing the rival's replies too. */
export function undoCoachMove(moves: Move[]): Move[] {
  const last = moves.findLastIndex((move) => move.drafter === "coach" || move.chosenByCoach);
  return last === -1 ? moves : moves.slice(0, last);
}

/**
 * The finished draft in the shape `POST /ai-coach/critique` expects. Null until both teams have five
 * picks in five different roles.
 */
export function buildCritiqueRequest(moves: Move[], context: DraftContext): CritiqueRequest | null {
  if (moves.length < DRAFT_TURNS.length) return null;
  if (openRoles(moves, "coach").length > 0 || openRoles(moves, "rival").length > 0) return null;
  const picks = (drafter: Drafter): CritiquePick[] =>
    teamPicks(moves, drafter).flatMap(({ champion, role }) => (role ? [{ champion_id: champion.id, role }] : []));
  const bans = (drafter: Drafter): string[] =>
    moves.flatMap((move) => (move.drafter === drafter && move.kind === "ban" ? [move.champion.id] : []));
  return {
    game_id: context.game.game_id,
    game_number: context.game.game_number,
    coach_team_id: context.coachTeamId,
    opponent_team_id: context.rivalTeamId,
    coach_picks: picks("coach"),
    coach_bans: bans("coach"),
    opponent_picks: picks("rival"),
    opponent_bans: bans("rival"),
    fearless_locked: [...context.lockedIds],
  };
}

/** The side a team had in this game; blue when the data does not say. */
export function sideOf(game: Pick<PracticeGame, "blue" | "red">, teamId: string): GameSide {
  return game.red?.team_id === teamId ? "red" : "blue";
}
