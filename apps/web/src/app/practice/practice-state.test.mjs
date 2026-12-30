import assert from "node:assert/strict";
import test from "node:test";

import {
  buildCritiqueRequest,
  buildChatRequest,
  buildOpponentRequest,
  createContext,
  currentTurn,
  DRAFT_TURNS,
  openRoles,
  pickWithoutRole,
  playCoachMove,
  playForRival,
  PRACTICE_ROLES,
  setRivalRole,
  sideOf,
  suggestMove,
  teamPicks,
  toRivalMove,
  unavailableChampionIds,
  undoCoachMove,
} from "./practice-state.ts";

// Made-up teams and champions only.
function pools(teamId, championsPerPlayer = 6) {
  return {
    team_id: teamId,
    name: `Team ${teamId}`,
    lineup_date: "2026-01-01",
    players: PRACTICE_ROLES.map((role) => ({
      player_id: `${teamId}-${role}`,
      name: `${teamId} ${role}`,
      role,
      games: 40,
      confidence: "medium",
      champions: Array.from({ length: championsPerPlayer }, (_, index) => ({
        champion_id: `${teamId}-${role}-${index}`,
        name: `${teamId} ${role} ${index}`,
        games: 20 - index,
        wins: 5,
        last_played: "2026-01-01",
      })),
    })),
  };
}

const players = { coach: pools("us"), rival: pools("them") };
const noPlayers = { coach: null, rival: null };
const catalog = Array.from({ length: 70 }, (_, index) => ({
  id: `extra-${index}`,
  name: `Extra ${index}`,
  portrait_url: null,
  role: null,
}));

const team = (id) => ({ team_id: id, name: id });
const action = (kind, teamId, id) => ({ kind, team_id: teamId, champion_id: id, champion_name: id && `Name ${id}` });

/** A recorded game with a full draft: "g1-us-pick-0" and so on. The teams change sides every game. */
function recordedGame(number, overrides = {}) {
  const draft = ["ban", "pick"].flatMap((kind) =>
    ["us", "them"].flatMap((id) => [0, 1, 2, 3, 4].map((index) => action(kind, id, `g${number}-${id}-${kind}-${index}`))),
  );
  const [blue, red] = number % 2 ? ["us", "them"] : ["them", "us"];
  return {
    game_id: `game-${number}`,
    game_number: number,
    blue: team(blue),
    red: team(red),
    winner_team_id: number % 2 ? "us" : "them",
    started_at: null,
    draft,
    ...overrides,
  };
}

/** The draft of one game of a match. `games` replaces recorded games by number; null removes one. */
function context({ gameNumber = 1, bestOf = 5, length = 5, coach = "us", games = {} } = {}) {
  const list = Array.from({ length }, (_, index) => index + 1)
    .map((number) => (number in games ? games[number] : recordedGame(number)))
    .filter(Boolean);
  const series = { best_of: bestOf, team_a: team("them"), team_b: team("us") };
  return createContext(series, list, list.find((game) => game.game_number === gameNumber), coach, catalog);
}

const ban = (drafter, id) => ({ drafter, kind: "ban", champion: { id, name: id }, role: null, reason: "" });
const pick = (drafter, id, role = null, estimatedRole = null) => ({
  drafter,
  kind: "pick",
  champion: { id, name: id },
  role,
  estimatedRole,
  reason: "",
});
/** Rival picks as [champion, estimated role]. */
const rivalPicks = (...picks) => picks.map(([id, estimate = null]) => pick("rival", id, null, estimate));
const rolesOf = (moves, drafter = "rival") => teamPicks(moves, drafter).map((move) => move.role);
const answer = (id, estimate = null, extra = {}) => ({
  status: "ok",
  choice: { champion_id: id, name: id, score: 1, reasons: ["Reason one.", "Reason two."], estimated_role: estimate },
  options: [],
  message: null,
  ...extra,
});

/** Plays a whole draft. The rival's roles come from `estimates`, one for each of its picks. */
function finishDraft(ctx, data = players, estimates = PRACTICE_ROLES) {
  let moves = [];
  for (let turn = currentTurn(moves, ctx.coachSide); turn; turn = currentTurn(moves, ctx.coachSide)) {
    const unavailable = unavailableChampionIds(moves, ctx);
    const spare = ctx.catalog.find((champion) => !unavailable.has(champion.id));
    if (turn.drafter === "rival") {
      assert.equal(buildOpponentRequest(moves, ctx).kind, turn.kind);
      const estimate = turn.kind === "pick" ? estimates[teamPicks(moves, "rival").length] : null;
      moves = [...moves, toRivalMove(answer(spare.id, estimate), turn.kind)];
      continue;
    }
    const role = turn.kind === "pick" ? openRoles(moves, "coach")[0] : null;
    const move = suggestMove(moves, ctx, data, turn.kind) ?? { ...ban("coach", spare.id), kind: turn.kind, role };
    const next = playCoachMove(moves, move, ctx);
    assert.equal(next.length, moves.length + 1, "every coach move must advance the draft");
    moves = next;
  }
  return moves;
}

test("the draft has 5 bans and 5 picks for each side", () => {
  assert.equal(DRAFT_TURNS.length, 20);
  for (const side of ["blue", "red"]) {
    for (const kind of ["ban", "pick"]) {
      assert.equal(DRAFT_TURNS.filter((turn) => turn.side === side && turn.kind === kind).length, 5);
    }
  }
});

test("the rival is only asked on its own turn", () => {
  assert.equal(buildOpponentRequest([], context()), null);
  const opening = buildOpponentRequest([], context({ gameNumber: 2 }));
  assert.equal(opening.team_id, "team_a");
  assert.equal(opening.kind, "ban");
  assert.equal(opening.series.blue_team, "them");
});

test("the Game 1 request carries the teams, the draft so far and the game being practised", () => {
  const request = buildOpponentRequest([ban("coach", "a")], context());
  assert.equal(request.team_grid_id, "them");
  assert.equal(request.user_grid_id, "us");
  assert.equal(request.team_id, "team_b");
  assert.equal(request.before_game_id, "game-1");
  assert.equal(request.draft.game_number, 1);
  assert.deepEqual(request.completed_games, []);
  assert.deepEqual(request.draft.actions, [{ kind: "ban", team_id: "team_a", champion_id: "a", role: null }]);
});

test("the match length is 3 only for a known best of 3, up to Game 3", () => {
  const bestOf = (options) => {
    const ctx = context(options);
    return buildOpponentRequest(ctx.coachSide === "blue" ? [ban("coach", "a")] : [], ctx).series.best_of;
  };
  assert.equal(bestOf({ bestOf: 3 }), 3);
  assert.equal(bestOf({ bestOf: 3, gameNumber: 3 }), 3);
  assert.equal(bestOf({ bestOf: 3, gameNumber: 4 }), 5, "the data must be wrong");
  assert.equal(bestOf({ bestOf: 5 }), 5);
  assert.equal(bestOf({ bestOf: 1 }), 5, "the endpoint only accepts 3 or 5");
  assert.equal(bestOf({ bestOf: null }), 5);
});

test("the backend's answer becomes a move with its reasons", () => {
  const move = toRivalMove(answer("x", null, { status: "limited", message: "Only 3 games." }), "ban");
  assert.equal(move.champion.id, "x");
  assert.equal(move.reason, "Reason one. Reason two. Only 3 games.");
  assert.equal(move.limited, true);
  assert.equal(toRivalMove(answer("x", "Mid"), "pick").limited, false);
});

test("a rejected answer is not a move", () => {
  assert.equal(toRivalMove({ status: "rejected", choice: null, options: [], message: "No legal champion was found." }, "pick"), null);
});

// --- Rival roles ---

test("the backend's estimate is the rival's role, and a ban never has one", () => {
  assert.deepEqual(rolesOf([toRivalMove(answer("x", "Mid"), "pick")]), ["Mid"]);
  assert.equal(toRivalMove(answer("x", "Mid"), "ban").estimatedRole, null);
});

test("a flex pick stays in the draft without a role until the coach sets one", () => {
  const moves = rivalPicks(["flex"], ["b", "Bot"]);
  assert.deepEqual(rolesOf(moves), [null, "Bot"]);
  assert.deepEqual(openRoles(moves, "rival"), ["Top", "Jungle", "Mid", "Support"]);
  assert.deepEqual(rolesOf(setRivalRole(moves, "flex", "Mid")), ["Mid", "Bot"]);
});

test("two picks with the same estimate never share the role", () => {
  assert.deepEqual(rolesOf(rivalPicks(["a", "Mid"], ["b", "Mid"])), ["Mid", null]);
});

test("the fifth role is certain once four are known", () => {
  const moves = rivalPicks(["a", "Top"], ["b"], ["c", "Mid"], ["d", "Bot"], ["e", "Support"]);
  assert.deepEqual(rolesOf(moves), ["Top", "Jungle", "Mid", "Bot", "Support"]);
  assert.deepEqual(rolesOf(moves.slice(0, 4)), ["Top", null, "Mid", "Bot"], "a role can still go to the fifth pick");
  const twoUnclear = rivalPicks(["a", "Top"], ["b"], ["c", "Mid"], ["d", "Mid"], ["e", "Support"]);
  assert.deepEqual(rolesOf(twoUnclear), ["Top", null, "Mid", null, "Support"]);
  assert.deepEqual(rolesOf(setRivalRole(twoUnclear, "d", "Bot")), ["Top", "Jungle", "Mid", "Bot", "Support"]);
});

test("the coach can correct an estimated role", () => {
  const moves = rivalPicks(["a", "Top"], ["b", "Mid"]);
  const corrected = setRivalRole(moves, "a", "Mid");
  assert.deepEqual(rolesOf(corrected), ["Mid", null], "the coach's choice beats the other pick's estimate");
  const moved = setRivalRole(corrected, "b", "Mid");
  assert.deepEqual(rolesOf(moved), [null, "Mid"], "a corrected estimate does not come back");
  assert.deepEqual(rolesOf(setRivalRole([pick("coach", "a", "Top")], "a", "Mid"), "coach"), ["Top"]);
});

test("only the roles the coach set are sent", () => {
  const bans = ["1", "2", "3", "4", "5", "6"].map((id, index) => ban(index % 2 ? "rival" : "coach", id));
  const moves = [...bans, pick("coach", "7", "Mid"), pick("rival", "8", null, "Top")];
  const roles = (list) => buildOpponentRequest(list, context()).draft.actions.slice(-2).map((item) => item.role);
  assert.deepEqual(roles(moves), ["Mid", null]);
  assert.deepEqual(roles(setRivalRole(moves, "8", "Jungle")), ["Mid", "Jungle"]);
});

// --- Earlier games ---

test("picks by both teams in earlier games are locked, and bans are not", () => {
  const ctx = context({ gameNumber: 3 });
  assert.equal(ctx.repeatedPick, null);
  assert.equal(ctx.lockedIds.size, 20);
  assert.ok(ctx.lockedIds.has("g1-us-pick-0") && ctx.lockedIds.has("g2-them-pick-4"));
  assert.ok(!ctx.lockedIds.has("g1-us-ban-0"));
  assert.ok(!ctx.lockedIds.has("g3-us-pick-0"), "the selected game's own draft is not used");
  assert.deepEqual(ctx.earlierGames.map((game) => [game.gameNumber, game.picks.length, game.gap]), [[1, 10, null], [2, 10, null]]);
  assert.equal(ctx.earlierGames[0].picks[0].name, "Name g1-us-pick-0");
  assert.deepEqual([...context().lockedIds], [], "Game 1 has no locks");
});

test("a locked champion can't be suggested, picked, banned or chosen for the rival", () => {
  const locked = action("pick", "us", "us-Mid-0");
  const game = recordedGame(1);
  const ctx = context({ gameNumber: 3, games: { 1: { ...game, draft: [locked, ...game.draft] } } });
  assert.equal(suggestMove([], ctx, players, "pick", "Mid").champion.id, "us-Mid-1");
  assert.deepEqual(playCoachMove([], ban("coach", "us-Mid-0"), ctx), []);
  const rivalTurn = [ban("coach", "a")];
  assert.equal(playForRival(rivalTurn, { id: "us-Mid-0", name: "" }, ctx), rivalTurn);
});

test("the request lists every earlier game with its own number and matches teams by ID", () => {
  const request = buildOpponentRequest([ban("coach", "a")], context({ gameNumber: 3 }));
  assert.equal(request.series.fearless, true);
  assert.equal(request.before_game_id, "game-3");
  assert.equal(request.draft.game_number, 3);
  assert.deepEqual(request.completed_games.map((game) => [game.game_number, game.winner]), [[1, "team_a"], [2, "team_b"]]);
  for (const game of request.completed_games) {
    assert.equal(game.actions.length, 20);
    for (const item of game.actions) assert.equal(item.team_id, item.champion_id.includes("-us-") ? "team_a" : "team_b");
  }
  // As red in Game 2, the coach is team B, also in the earlier game they played as blue.
  const [first] = buildOpponentRequest([], context({ gameNumber: 2 })).completed_games;
  assert.equal(first.winner, "team_b");
  assert.equal(first.actions[0].team_id, "team_b");
});

test("a champion picked in two games means the match was not Fearless", () => {
  const game = recordedGame(4);
  const repeat = { ...game, draft: [...game.draft.slice(1), action("pick", "them", "g1-us-pick-0")] };
  // The repeat is in Game 4, so all games count and not only the earlier ones.
  const ctx = context({ gameNumber: 3, games: { 4: repeat } });
  assert.deepEqual(ctx.repeatedPick, { name: "Name g1-us-pick-0", gameNumbers: [1, 4] });
  assert.equal(ctx.lockedIds.size, 0);
  const request = buildOpponentRequest([ban("coach", "a")], ctx);
  assert.equal(request.series.fearless, false);
  assert.equal(request.completed_games.length, 2, "the rival still gets the earlier drafts");
  assert.deepEqual(buildCritiqueRequest(finishDraft(ctx), ctx).fearless_locked, []);
});

test("a champion banned in one game and picked in another is still Fearless", () => {
  const game = recordedGame(2);
  const ctx = context({ gameNumber: 3, games: { 2: { ...game, draft: [action("ban", "us", "g1-us-pick-0"), ...game.draft.slice(1)] } } });
  assert.equal(ctx.repeatedPick, null);
});

test("a missing game keeps the other games' numbers and is named", () => {
  const ctx = context({ gameNumber: 4, games: { 2: null } });
  assert.deepEqual(ctx.earlierGames.map((game) => game.picks.length), [10, 0, 10]);
  assert.deepEqual(ctx.earlierGames.map((game) => Boolean(game.gap)), [false, true, false]);
  assert.match(ctx.earlierGames[1].gap, /missing/);
  assert.equal(ctx.lockedIds.size, 20);
  const request = buildOpponentRequest([], ctx);
  assert.deepEqual(request.completed_games.map((game) => game.game_number), [1, 3]);
  assert.equal(request.draft.game_number, 4);
});

test("a game without a draft, or with part of one, locks what is known", () => {
  const partial = recordedGame(2);
  const picksOnly = partial.draft.filter((item) => item.kind === "pick").slice(0, 7);
  const ctx = context({ gameNumber: 3, games: { 1: recordedGame(1, { draft: [] }), 2: { ...partial, draft: picksOnly } } });
  assert.match(ctx.earlierGames[0].gap, /No picks are recorded/);
  assert.match(ctx.earlierGames[1].gap, /Only 7 of 10/);
  assert.equal(ctx.lockedIds.size, 7);
  assert.deepEqual(buildOpponentRequest([ban("coach", "a")], ctx).completed_games.map((game) => game.actions.length), [0, 7]);
});

test("a missed ban is left out, and is not a gap", () => {
  const game = recordedGame(1);
  const ctx = context({ gameNumber: 2, games: { 1: { ...game, draft: [action("ban", "us", null), ...game.draft.slice(1)] } } });
  assert.equal(ctx.earlierGames[0].gap, null);
  const [first] = buildOpponentRequest([], ctx).completed_games;
  assert.equal(first.actions.length, 19);
  assert.ok(first.actions.every((item) => item.champion_id));
});

test("an unknown winner never ends the match early", () => {
  const winnersWith = (results, bestOf = 5) => {
    const games = Object.fromEntries(results.map((id, index) => [index + 1, recordedGame(index + 1, { winner_team_id: id })]));
    const ctx = context({ gameNumber: results.length + 1, bestOf, games });
    const request = buildOpponentRequest(ctx.coachSide === "blue" ? [ban("coach", "a")] : [], ctx);
    const coach = ctx.coachSide === "blue" ? "team_a" : "team_b";
    return request.completed_games.map((game) => (game.winner === coach ? "us" : "them"));
  };
  assert.deepEqual(winnersWith([null, "us", "us"]), ["them", "us", "us"]);
  assert.deepEqual(winnersWith([null, "them", "them", null]), ["us", "them", "them", "us"]);
  assert.deepEqual(winnersWith([null, "us"], 3), ["them", "us"]);
  assert.equal(new Set(winnersWith([null, null], 3)).size, 2);
  assert.equal(winnersWith([null, null, null, null]).filter((id) => id === "us").length, 2);
});

// --- Suggestions ---

test("a pick suggests the coach's own pool and a ban targets the rival", () => {
  assert.equal(suggestMove([], context(), players, "pick", "Mid").champion.id, "us-Mid-0");
  const suggestion = suggestMove([], context(), players, "ban");
  assert.match(suggestion.champion.id, /^them-/);
  assert.equal(suggestion.role, null);
  assert.match(suggestion.reason, /in 20 of 40 recorded games/);
  assert.equal(suggestMove([], context(), noPlayers, "ban"), null);
});

test("a ban targets a role the rival still has open", () => {
  const moves = rivalPicks(["a", "Bot"], ["b", "Jungle"], ["c", "Mid"], ["d", "Support"]);
  assert.match(suggestMove(moves, context(), players, "ban").champion.id, /^them-Top-/);
});

// --- Whole drafts and the critique ---

test("drafts always finish legally, in every game and even with little or no player data", () => {
  const cases = [
    [context(), players],
    [context({ coach: "them" }), { coach: pools("them"), rival: pools("us") }],
    [context(), noPlayers],
    [context({ gameNumber: 2 }), { coach: pools("us"), rival: pools("them", 1) }],
    [context(), { coach: pools("same"), rival: pools("same") }],
    [context({ gameNumber: 5 }), players],
    [context({ gameNumber: 4, games: { 2: null } }), noPlayers],
  ];
  for (const [ctx, data] of cases) {
    const moves = finishDraft(ctx, data);
    assert.equal(moves.length, 20);
    assert.equal(new Set(moves.map((move) => move.champion.id)).size, 20, "no champion is used twice");
    assert.ok(moves.every((move) => !ctx.lockedIds.has(move.champion.id)), "no locked champion is used");
    const request = buildCritiqueRequest(moves, ctx);
    assert.equal(request.game_id, ctx.game.game_id);
    assert.equal(request.game_number, ctx.game.game_number);
    assert.equal(request.coach_bans.length, 5);
    assert.equal(request.opponent_bans.length, 5);
    assert.deepEqual(new Set(request.fearless_locked), ctx.lockedIds);
    for (const picks of [request.coach_picks, request.opponent_picks]) {
      assert.deepEqual(picks.map((item) => item.role).sort(), [...PRACTICE_ROLES].sort());
    }
  }
});

test("the critique unlocks once every rival role is known", () => {
  const ctx = context({ gameNumber: 3 });
  const moves = finishDraft(ctx, players, ["Top", null, "Mid", "Mid", "Support"]);
  assert.equal(buildCritiqueRequest(moves, ctx), null);
  const unclear = pickWithoutRole(moves);
  assert.ok(unclear);

  const ready = setRivalRole(moves, unclear.champion.id, "Bot");
  assert.equal(pickWithoutRole(ready), null);
  const { opponent_picks } = buildCritiqueRequest(ready, ctx);
  assert.equal(opponent_picks.find((item) => item.champion_id === unclear.champion.id).role, "Bot");
  assert.deepEqual(opponent_picks.map((item) => item.role), ["Top", "Bot", "Mid", "Jungle", "Support"]);
});

test("chat draft context maps blue and red teams and includes known pick roles", () => {
  const ctx = context();
  const moves = [
    pick("coach", "coach-blue", "Mid"),
    pick("rival", "rival-red", null, "Top"),
    ban("coach", "coach-ban"),
    ban("rival", "rival-ban"),
  ];

  const request = buildChatRequest("  What do they pick?  ", moves, ctx);

  assert.equal(request.question, "What do they pick?");
  assert.equal(request.opponent_team_id, ctx.rivalTeamId);
  assert.deepEqual(request.current_draft, [
    { kind: "pick", team_id: "team_a", champion_id: "coach-blue", role: "Mid" },
    { kind: "pick", team_id: "team_b", champion_id: "rival-red", role: "Top" },
    { kind: "ban", team_id: "team_a", champion_id: "coach-ban" },
    { kind: "ban", team_id: "team_b", champion_id: "rival-ban" },
  ]);
});

test("chat draft context keeps blue and red team IDs when the coach is red", () => {
  const ctx = context({ coach: "them" });
  const request = buildChatRequest("Why these picks?", [pick("coach", "coach-red", "Support"), pick("rival", "rival-blue", null, "Jungle")], ctx);

  assert.deepEqual(request.current_draft, [
    { kind: "pick", team_id: "team_b", champion_id: "coach-red", role: "Support" },
    { kind: "pick", team_id: "team_a", champion_id: "rival-blue", role: "Jungle" },
  ]);
});

test("chat requests support an empty draft and reject invalid questions", () => {
  const ctx = context();

  assert.deepEqual(buildChatRequest("What should I watch for?", [], ctx).current_draft, []);
  assert.equal(buildChatRequest("   ", [], ctx), null);
  assert.equal(buildChatRequest("x".repeat(501), [], ctx), null);
  assert.equal(buildChatRequest("A question", [], null), null);
  const withoutDraftContext = buildChatRequest("A question", [], null, "rival-id");
  assert.equal(withoutDraftContext.opponent_team_id, "rival-id");
  assert.deepEqual(withoutDraftContext.current_draft, []);
  assert.equal(buildChatRequest("A question", [pick("coach", "champ")], null, "rival-id"), null);
  assert.equal(buildChatRequest("A question", [], null, "  "), null);
});

test("an unfinished draft has no critique request", () => {
  const ctx = context();
  assert.equal(buildCritiqueRequest([], ctx), null);
  assert.equal(buildCritiqueRequest(finishDraft(ctx).slice(0, -1), ctx), null);
});

// --- Moves ---

test("illegal moves change nothing", () => {
  const ctx = context();
  const moves = [ban("coach", "a"), ban("rival", "b")];
  assert.equal(playCoachMove(moves, ban("coach", "b"), ctx), moves, "champion already banned");
  assert.equal(playCoachMove(moves, pick("coach", "c", "Mid"), ctx), moves, "wrong kind of turn");
  assert.equal(playCoachMove([ban("coach", "a")], ban("coach", "c"), ctx).length, 1, "not the coach's turn");
});

test("the coach can choose for the rival, but only on its turn and only a free champion", () => {
  const ctx = context();
  const moves = [ban("coach", "a")];
  const next = playForRival(moves, { id: "b", name: "B" }, ctx);
  assert.equal(next.length, 2);
  assert.deepEqual([next[1].drafter, next[1].kind, next[1].champion.id], ["rival", "ban", "b"]);
  assert.equal(playForRival(moves, { id: "a", name: "A" }, ctx), moves, "champion already banned");
  assert.equal(playForRival(next, { id: "c", name: "C" }, ctx), next, "the coach's own turn");
});

test("a pick chosen for the rival needs a role from the coach", () => {
  const ctx = context();
  const bans = ["1", "2", "3", "4", "5", "6"].map((id, index) => ban(index % 2 ? "rival" : "coach", id));
  const moves = playForRival([...bans, pick("coach", "7", "Mid")], { id: "8", name: "Eight" }, ctx);
  assert.deepEqual(rolesOf(moves), [null]);
  assert.equal(pickWithoutRole(moves).champion.name, "Eight");
});

test("undo returns to the coach's last choice, also one made for the rival", () => {
  const start = [ban("rival", "a")];
  assert.deepEqual(undoCoachMove([...start, ban("coach", "b"), ban("rival", "c")]), start);
  assert.equal(undoCoachMove(start), start);

  const moves = [ban("coach", "a")];
  const chosen = playForRival(moves, { id: "b", name: "B" }, context());
  assert.deepEqual(undoCoachMove(chosen), moves);
  assert.deepEqual(undoCoachMove(moves), []);
});

test("undo keeps the roles the coach set on the picks that stay", () => {
  const moves = setRivalRole([...rivalPicks(["a"]), pick("coach", "b", "Top"), ...rivalPicks(["c"])], "a", "Mid");
  assert.deepEqual(rolesOf(undoCoachMove(moves)), ["Mid"]);
});

test("a team keeps the side it had in the game", () => {
  assert.equal(sideOf({ blue: { team_id: "a" }, red: { team_id: "b" } }, "b"), "red");
  assert.equal(sideOf({ blue: null, red: null }, "b"), "blue");
});
