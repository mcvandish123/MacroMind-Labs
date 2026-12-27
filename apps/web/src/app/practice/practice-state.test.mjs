import assert from "node:assert/strict";
import test from "node:test";

import {
  buildCritiqueRequest,
  buildOpponentRequest,
  currentTurn,
  DRAFT_TURNS,
  openRoles,
  playCoachMove,
  PRACTICE_ROLES,
  sideOf,
  suggestMove,
  toRivalMove,
  undoCoachMove,
  usedChampionIds,
  withRivalRoles,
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

const catalog = Array.from({ length: 40 }, (_, index) => ({
  id: `extra-${index}`,
  name: `Extra ${index}`,
  portrait_url: null,
  role: null,
}));

function context(overrides = {}) {
  return { coachSide: "blue", coachTeamId: "us", rivalTeamId: "them", gameNumber: 1, bestOf: 5, coachPools: pools("us"), rivalPools: pools("them"), catalog, ...overrides };
}

const ban = (drafter, id) => ({ drafter, kind: "ban", champion: { id, name: id }, role: null, reason: "" });
const pick = (drafter, id, role = null) => ({ drafter, kind: "pick", champion: { id, name: id }, role, reason: "" });
const answer = (id, extra = {}) => ({
  status: "ok",
  choice: { champion_id: id, name: id, score: 1, reasons: ["Reason one.", "Reason two."] },
  options: [],
  message: null,
  ...extra,
});

/** Plays a whole draft, with the first unused champion as the backend's answer. */
function finishDraft(ctx) {
  let moves = [];
  for (let turn = currentTurn(moves, ctx.coachSide); turn; turn = currentTurn(moves, ctx.coachSide)) {
    const used = usedChampionIds(moves);
    if (turn.drafter === "rival") {
      const request = buildOpponentRequest(moves, ctx);
      assert.equal(request.kind, turn.kind);
      moves = [...moves, toRivalMove(answer(ctx.catalog.find((champion) => !used.has(champion.id)).id), turn.kind)];
      continue;
    }
    const spare = ctx.catalog.findLast((champion) => !used.has(champion.id));
    const role = turn.kind === "pick" ? openRoles(moves, "coach")[0] : null;
    const move = suggestMove(withRivalRoles(moves, ctx), ctx, turn.kind) ?? { ...ban("coach", spare.id), kind: turn.kind, role };
    const next = playCoachMove(moves, move, ctx);
    assert.equal(next.length, moves.length + 1, "every coach move must advance the draft");
    moves = next;
  }
  return withRivalRoles(moves, ctx);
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
  const opening = buildOpponentRequest([], context({ coachSide: "red" }));
  assert.equal(opening.team_id, "team_a");
  assert.equal(opening.kind, "ban");
  assert.equal(opening.series.blue_team, "them");
});

test("the rival request carries the teams and the draft so far", () => {
  const moves = [ban("coach", "a")];
  const request = buildOpponentRequest(moves, context({ bestOf: 1 }));
  assert.equal(request.team_grid_id, "them");
  assert.equal(request.user_grid_id, "us");
  assert.equal(request.team_id, "team_b");
  assert.equal(request.series.best_of, 3, "the endpoint only accepts 3 or 5");
  assert.equal(request.draft.game_number, 1);
  assert.deepEqual(request.draft.actions, [{ kind: "ban", team_id: "team_a", champion_id: "a", role: null }]);
});

test("the coach's roles are sent, but estimated rival roles are not", () => {
  const moves = [
    ...["1", "2", "3", "4", "5", "6"].map((id, index) => ban(index % 2 ? "rival" : "coach", id)),
    pick("coach", "7", "Mid"),
    pick("rival", "8", "Top"),
  ];
  const { actions } = buildOpponentRequest(moves, context()).draft;
  assert.deepEqual(actions.slice(-2).map((action) => action.role), ["Mid", null]);
});

test("the backend's answer becomes a move with its reasons", () => {
  const move = toRivalMove(answer("x", { status: "limited", message: "Only 3 games." }), "ban");
  assert.equal(move.champion.id, "x");
  assert.equal(move.reason, "Reason one. Reason two. Only 3 games.");
  assert.throws(() => toRivalMove({ status: "rejected", choice: null, options: [], message: "No legal champion was found." }, "pick"), /No legal/);
});

test("rival picks get different roles that match where they were played", () => {
  const rolesOf = (ids) => withRivalRoles(ids.map((id) => pick("rival", id)), context()).map((move) => move.role);
  assert.deepEqual(rolesOf(["them-Support-0", "them-Top-1", "us-Mid-0"]), ["Support", "Top", "Mid"]);
  assert.deepEqual(rolesOf(["unknown", "them-Top-0"]), ["Jungle", "Top"], "an unknown champion takes a free role");
  assert.equal(new Set(rolesOf(["them-Top-0", "them-Top-1", "them-Top-2", "x", "y"])).size, 5);
});

test("a pick suggests the coach's own pool and a ban targets the rival", () => {
  assert.equal(suggestMove([], context(), "pick", "Mid").champion.id, "us-Mid-0");
  const suggestion = suggestMove([], context(), "ban");
  assert.match(suggestion.champion.id, /^them-/);
  assert.equal(suggestion.role, null);
  assert.match(suggestion.reason, /in 20 of 40 recorded games/);
});

test("drafts always finish legally, even with little or no player data", () => {
  const cases = [
    context(),
    context({ coachSide: "red" }),
    context({ coachPools: null, rivalPools: null }),
    context({ coachSide: "red", rivalPools: pools("them", 1) }),
    context({ coachPools: pools("same"), rivalPools: pools("same") }),
  ];
  for (const ctx of cases) {
    const moves = finishDraft(ctx);
    assert.equal(moves.length, 20);
    assert.equal(usedChampionIds(moves).size, 20, "no champion is used twice");
    const request = buildCritiqueRequest(moves, { game_id: "g1", game_number: 1 }, "us", "them");
    assert.equal(request.coach_bans.length, 5);
    assert.equal(request.opponent_bans.length, 5);
    for (const picks of [request.coach_picks, request.opponent_picks]) {
      assert.deepEqual(picks.map((item) => item.role).sort(), [...PRACTICE_ROLES].sort());
    }
  }
});

test("illegal moves change nothing", () => {
  const ctx = context();
  const moves = [ban("coach", "a"), ban("rival", "b")];
  assert.equal(playCoachMove(moves, ban("coach", "b"), ctx), moves, "champion already banned");
  assert.equal(playCoachMove(moves, pick("coach", "c", "Mid"), ctx), moves, "wrong kind of turn");
  assert.equal(playCoachMove([ban("coach", "a")], ban("coach", "c"), ctx).length, 1, "not the coach's turn");
});

test("undo returns to the coach's previous turn", () => {
  const start = [ban("rival", "a")];
  assert.deepEqual(undoCoachMove([...start, ban("coach", "b"), ban("rival", "c")]), start);
  assert.equal(undoCoachMove(start), start);
});

test("an unfinished draft has no critique request", () => {
  assert.equal(buildCritiqueRequest([], { game_id: "g1", game_number: 1 }, "us", "them"), null);
});

test("a team keeps the side it had in the game", () => {
  assert.equal(sideOf({ blue: { team_id: "a" }, red: { team_id: "b" } }, "b"), "red");
  assert.equal(sideOf({ blue: null, red: null }, "b"), "blue");
});
