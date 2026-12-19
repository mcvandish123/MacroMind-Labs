import assert from "node:assert/strict";
import test from "node:test";

import {
  createInitialSnapshot,
  createScenarioSnapshotAtBoundary,
  isCurrentDraftActionResponse,
  matchGridTeam,
} from "./planner-state.ts";

function createMainSnapshot() {
  const snapshot = createInitialSnapshot();
  snapshot.draft.actions = [
    { kind: "ban", team_id: "team_a", champion_id: "101" },
    { kind: "pick", team_id: "team_a", champion_id: "202", role: "Top" },
    { kind: "ban", team_id: "team_b", champion_id: "303" },
  ];
  snapshot.draft.team_sides = { team_a: "blue", team_b: "red" };
  snapshot.completedGames = [
    {
      game_number: 1,
      winner: "team_a",
      actions: [{ kind: "pick", team_id: "team_a", champion_id: "404", role: "Jungle" }],
      team_sides: { team_a: "blue", team_b: "red" },
    },
  ];
  snapshot.score = { team_a: 1, team_b: 0 };
  return snapshot;
}

test("A, B and C clone the selected main-draft boundary independently", () => {
  const main = createMainSnapshot();
  const scenarios = [
    createScenarioSnapshotAtBoundary(main, 2, "scenario_a"),
    createScenarioSnapshotAtBoundary(main, 2, "scenario_b"),
    createScenarioSnapshotAtBoundary(main, 2, "scenario_c"),
  ];

  assert.deepEqual(scenarios.map(({ draft }) => draft.branch), ["scenario_a", "scenario_b", "scenario_c"]);
  for (const scenario of scenarios) {
    assert.deepEqual(scenario.draft.actions, main.draft.actions.slice(0, 2));
    assert.deepEqual(scenario.completedGames, main.completedGames);
    assert.deepEqual(scenario.score, main.score);
    assert.notStrictEqual(scenario.draft.actions, main.draft.actions);
    assert.notStrictEqual(scenario.completedGames, main.completedGames);
    assert.notStrictEqual(scenario.completedGames[0].actions, main.completedGames[0].actions);
  }

  scenarios[0].draft.actions[0].champion_id = "changed";
  scenarios[0].completedGames[0].actions[0].champion_id = "changed";
  scenarios[0].score.team_a = 99;

  assert.equal(main.draft.actions[0].champion_id, "101");
  assert.equal(main.completedGames[0].actions[0].champion_id, "404");
  assert.equal(main.score.team_a, 1);
  assert.equal(scenarios[1].draft.actions[0].champion_id, "101");
  assert.equal(scenarios[1].completedGames[0].actions[0].champion_id, "404");
  assert.equal(scenarios[1].score.team_a, 1);
});

test("scenario action boundaries are safely clamped", () => {
  const main = createMainSnapshot();

  assert.equal(createScenarioSnapshotAtBoundary(main, -2, "scenario_a").draft.actions.length, 0);
  assert.equal(createScenarioSnapshotAtBoundary(main, 100, "scenario_b").draft.actions.length, 3);
  assert.equal(createScenarioSnapshotAtBoundary(main, Number.NaN, "scenario_c").draft.actions.length, 0);
  assert.equal(main.draft.actions.length, 3);
});

test("draft responses from an older branch or revision are discarded", () => {
  assert.equal(isCurrentDraftActionResponse(8, 8, 14, 14), true);
  assert.equal(isCurrentDraftActionResponse(7, 8, 14, 14), false);
  assert.equal(isCurrentDraftActionResponse(8, 8, 13, 14), false);
});

test("typed team names match one GRID team or none", () => {
  const teams = ["Cloud9 Kia", "Karmine Corp", "Karmine Corp Blue", "Team Liquid", "Team Vitality"].map((name) => ({
    team_id: name,
    name,
  }));

  assert.equal(matchGridTeam(" cloud9 ", teams)?.name, "Cloud9 Kia");
  assert.equal(matchGridTeam("karmine corp", teams)?.name, "Karmine Corp");
  assert.equal(matchGridTeam("Team", teams), undefined);
  assert.equal(matchGridTeam("", teams), undefined);
});
