import assert from "node:assert/strict";
import test from "node:test";

import {
  createInitialSnapshot,
  createScenarioSnapshotAtBoundary,
  filterChampions,
  findSlotActionIndex,
  getChampionRoles,
  getChampionAvailability,
  getFirstOpenBanSlot,
  getFearlessLockedChampions,
  getObservedWinRate,
  getOverflowCount,
  getPoolWarning,
  getTeamBanSlots,
  hasChampionRoleData,
  isCurrentDraftActionResponse,
  matchesChampionFilter,
  matchGridTeam,
  normalizeBanSlots,
  pushDraftHistory,
  removeDraftSlot,
  replaceDraftActionAt,
  restoreIglRoles,
  restorePlannerSnapshot,
  undoDraftActions,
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

test("ban slots preserve explicit positions and place legacy bans in the remaining slots", () => {
  const draft = createInitialSnapshot().draft;
  draft.actions = [
    { kind: "ban", team_id: "team_a", champion_id: "legacy-first" },
    { kind: "ban", team_id: "team_a", champion_id: "explicit-fourth", slot: 3 },
    { kind: "ban", team_id: "team_a", champion_id: "legacy-second" },
    { kind: "ban", team_id: "team_b", champion_id: "other-team", slot: 1 },
  ];

  assert.deepEqual(
    getTeamBanSlots(draft, "team_a").map((action) => action?.champion_id ?? null),
    ["legacy-first", "legacy-second", null, "explicit-fourth", null],
  );
  assert.deepEqual(
    getTeamBanSlots(draft, "team_b").map((action) => action?.champion_id ?? null),
    [null, "other-team", null, null, null],
  );
  assert.equal(getFirstOpenBanSlot(draft, "team_a"), 2);

  const normalized = normalizeBanSlots(draft);
  assert.deepEqual(
    normalized.actions.map((action) => action.slot ?? null),
    [0, 3, 1, 1],
  );
  assert.equal(draft.actions[0].slot, undefined);
});

test("removing first, middle and latest pick or ban slots leaves other teams and slots intact", () => {
  const draft = createInitialSnapshot().draft;
  draft.team_sides = { team_a: "blue", team_b: "red" };
  draft.actions = [
    { kind: "pick", team_id: "team_a", champion_id: "pick-first", role: "Top" },
    { kind: "ban", team_id: "team_a", champion_id: "ban-first", slot: 0 },
    { kind: "pick", team_id: "team_b", champion_id: "pick-middle", role: "Jungle" },
    { kind: "ban", team_id: "team_b", champion_id: "ban-middle", slot: 2 },
    { kind: "pick", team_id: "team_a", champion_id: "pick-latest", role: "Support" },
    { kind: "ban", team_id: "team_a", champion_id: "ban-latest", slot: 4 },
  ];
  const cases = [
    { target: { kind: "pick", teamId: "team_a", role: "Top" }, champion: "pick-first" },
    { target: { kind: "pick", teamId: "team_b", role: "Jungle" }, champion: "pick-middle" },
    { target: { kind: "pick", teamId: "team_a", role: "Support" }, champion: "pick-latest" },
    { target: { kind: "ban", teamId: "team_a", slot: 0 }, champion: "ban-first" },
    { target: { kind: "ban", teamId: "team_b", slot: 2 }, champion: "ban-middle" },
    { target: { kind: "ban", teamId: "team_a", slot: 4 }, champion: "ban-latest" },
  ];

  for (const { target, champion } of cases) {
    const index = findSlotActionIndex(draft, target);
    assert.notEqual(index, null);
    const updated = removeDraftSlot(draft, target);
    assert.equal(updated.actions.some((action) => action.champion_id === champion), false);
    assert.equal(updated.actions.length, draft.actions.length - 1);
    assert.deepEqual(
      updated.actions.filter((action) => action.champion_id !== champion),
      draft.actions.filter((action) => action.champion_id !== champion),
    );
    assert.equal(
      getChampionAvailability(champion, updated, [], true),
      "available",
    );
  }
});

test("a cleared ban slot stays open and can be filled without shifting later bans", () => {
  const draft = createInitialSnapshot().draft;
  draft.actions = [
    { kind: "ban", team_id: "team_a", champion_id: "legacy-zero" },
    { kind: "ban", team_id: "team_a", champion_id: "legacy-one" },
    { kind: "ban", team_id: "team_a", champion_id: "legacy-two" },
  ];
  const normalized = normalizeBanSlots(draft);
  const cleared = removeDraftSlot(normalized, { kind: "ban", teamId: "team_a", slot: 1 });

  assert.deepEqual(
    getTeamBanSlots(cleared, "team_a").map((action) => action?.champion_id ?? null),
    ["legacy-zero", null, "legacy-two", null, null],
  );
  assert.equal(getFirstOpenBanSlot(cleared, "team_a"), 1);

  const refilled = {
    ...cleared,
    actions: [...cleared.actions, { kind: "ban", team_id: "team_a", champion_id: "replacement", slot: 1 }],
  };
  assert.deepEqual(
    getTeamBanSlots(refilled, "team_a").map((action) => action?.champion_id ?? null),
    ["legacy-zero", "replacement", "legacy-two", null, null],
  );
});

test("replacement preserves first, middle and latest pick and ban slots for both teams", () => {
  const draft = createInitialSnapshot().draft;
  draft.actions = [
    { kind: "pick", team_id: "team_a", champion_id: "pick-first", role: "Top" },
    { kind: "ban", team_id: "team_a", champion_id: "ban-first", slot: 0 },
    { kind: "pick", team_id: "team_b", champion_id: "pick-middle", role: "Jungle" },
    { kind: "ban", team_id: "team_b", champion_id: "ban-middle", slot: 2 },
    { kind: "pick", team_id: "team_a", champion_id: "pick-latest", role: "Support" },
    { kind: "ban", team_id: "team_a", champion_id: "ban-latest", slot: 4 },
  ];
  const cases = [
    { target: { kind: "pick", teamId: "team_a", role: "Top" }, replacement: "replacement-pick-first" },
    { target: { kind: "ban", teamId: "team_a", slot: 0 }, replacement: "replacement-ban-first" },
    { target: { kind: "pick", teamId: "team_b", role: "Jungle" }, replacement: "replacement-pick-middle" },
    { target: { kind: "ban", teamId: "team_b", slot: 2 }, replacement: "replacement-ban-middle" },
    { target: { kind: "pick", teamId: "team_a", role: "Support" }, replacement: "replacement-pick-latest" },
    { target: { kind: "ban", teamId: "team_a", slot: 4 }, replacement: "replacement-ban-latest" },
  ];

  for (const { target, replacement } of cases) {
    const index = findSlotActionIndex(draft, target);
    assert.notEqual(index, null);
    const original = draft.actions[index];
    const updated = replaceDraftActionAt(draft, index, {
      ...original,
      champion_id: replacement,
    });

    assert.equal(updated.actions[index].champion_id, replacement);
    assert.equal(updated.actions[index].kind, original.kind);
    assert.equal(updated.actions[index].team_id, original.team_id);
    assert.equal(updated.actions[index].role, original.role);
    assert.equal(updated.actions[index].slot, original.slot);
    assert.deepEqual(
      updated.actions.filter((_, actionIndex) => actionIndex !== index),
      draft.actions.filter((_, actionIndex) => actionIndex !== index),
    );
  }
});

test("Undo restores removes and replacements, then falls back to removing the latest action", () => {
  const draft = createInitialSnapshot().draft;
  draft.actions = [
    { kind: "pick", team_id: "team_a", champion_id: "original", role: "Top" },
    { kind: "ban", team_id: "team_b", champion_id: "ban", slot: 2 },
  ];

  const afterRemove = removeDraftSlot(draft, { kind: "pick", teamId: "team_a", role: "Top" });
  const afterRemoveHistory = pushDraftHistory([], draft.actions);
  const undoRemove = undoDraftActions(afterRemove.actions, afterRemoveHistory);
  assert.deepEqual(undoRemove.actions, draft.actions);
  assert.deepEqual(undoRemove.history, []);

  const replacement = {
    ...draft.actions[0],
    champion_id: "replacement",
  };
  const afterReplace = replaceDraftActionAt(draft, 0, replacement);
  const afterReplaceHistory = pushDraftHistory([], draft.actions);
  const undoReplace = undoDraftActions(afterReplace.actions, afterReplaceHistory);
  assert.deepEqual(undoReplace.actions, draft.actions);

  assert.deepEqual(undoDraftActions(afterReplace.actions, []).actions, [replacement]);
});

test("scenario draft edits and history remain isolated from the main draft", () => {
  const main = createMainSnapshot();
  const scenario = createScenarioSnapshotAtBoundary(main, main.draft.actions.length, "scenario_a");
  const scenarioHistory = pushDraftHistory([], scenario.draft.actions);
  scenario.draft = removeDraftSlot(scenario.draft, {
    kind: "pick",
    teamId: "team_a",
    role: "Top",
  });

  assert.notDeepEqual(scenario.draft.actions, main.draft.actions);
  assert.deepEqual(undoDraftActions(scenario.draft.actions, scenarioHistory).actions, main.draft.actions);
  assert.deepEqual(main.draft.actions, createMainSnapshot().draft.actions);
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

test("saved IGL roles restore valid roles and clear missing or unknown values", () => {
  assert.deepEqual(restoreIglRoles({ team_a: "Jungle", team_b: null }), { team_a: "Jungle", team_b: null });
  assert.deepEqual(restoreIglRoles({}), { team_a: null, team_b: null });
  assert.deepEqual(restoreIglRoles(undefined), { team_a: null, team_b: null });
  assert.deepEqual(restoreIglRoles({ team_a: "Coach" }), { team_a: null, team_b: null });
});

test("GRID matching accepts nullable team names", () => {
  const teams = [
    { team_id: "missing-name", name: null },
    { team_id: "cloud9", name: "Cloud9 Kia" },
  ];

  assert.equal(matchGridTeam("cloud9", teams)?.team_id, "cloud9");
  assert.equal(matchGridTeam("unknown", teams), undefined);
});

test("Fearless locks are global across teams, unique, and based on picks only", () => {
  const completed = [
    {
      game_number: 1,
      winner: "team_a",
      actions: [
        { kind: "pick", team_id: "team_a", champion_id: "a" },
        { kind: "pick", team_id: "team_a", champion_id: "a" },
        { kind: "pick", team_id: "team_b", champion_id: "b" },
        { kind: "ban", team_id: "team_a", champion_id: "ban" },
      ],
      team_sides: null,
    },
  ];

  assert.deepEqual(getFearlessLockedChampions(completed), ["a", "b"]);
});

test("pool overflow and observed win rate handle empty data", () => {
  assert.equal(getOverflowCount(20, 5), 15);
  assert.equal(getOverflowCount(3, 5), 0);
  assert.equal(getOverflowCount(8, 4), 4);
  assert.equal(getObservedWinRate({ champions: [] }), null);
  assert.equal(
    getObservedWinRate({ champions: [{ games: 4, wins: 3 }, { games: 2, wins: 1 }] }),
    4 / 6,
  );
});

test("restoring a backend snapshot rebuilds its score from completed games", () => {
  const restored = restorePlannerSnapshot({
    draft: {
      game_number: 3,
      branch: "scenario_b",
      actions: [{ kind: "ban", team_id: "team_a", champion_id: "champion-1" }],
      team_sides: { team_a: "red", team_b: "blue" },
    },
    completed_games: [
      { game_number: 1, winner: "team_a", actions: [], team_sides: null },
      { game_number: 2, winner: "team_b", actions: [], team_sides: null },
      { game_number: 3, winner: "team_a", actions: [], team_sides: null },
    ],
  });

  assert.deepEqual(restored.score, { team_a: 2, team_b: 1 });
  assert.equal(restored.draft.branch, "scenario_b");
  assert.equal(restored.completedGames.length, 3);
});

test("pool warnings count comfort champions against the games still to play", () => {
  const player = (comfort, confidence = "high") => ({
    confidence,
    champions: [
      ...Array.from({ length: comfort }, (_, index) => ({ champion_id: `c${index}`, games: 3 })),
      { champion_id: "rare", games: 2 },
    ],
  });
  const draft = (game_number, actions = []) => ({ game_number, branch: "main", actions, team_sides: null });
  const pick = (champion_id) => ({ kind: "pick", team_id: "team_b", champion_id, role: "Top" });
  const warn = (pool, state, { hasPick = false, completed = [], fearless = true } = {}) =>
    getPoolWarning(pool, hasPick, state, completed, fearless, 5);

  assert.equal(warn(player(8), draft(1)), null);
  assert.deepEqual(warn(player(7), draft(1)), { level: "low", comfortLeft: 7, gamesToCover: 5 });
  assert.deepEqual(warn(player(4), draft(1)), { level: "short", comfortLeft: 4, gamesToCover: 5 });

  // A pick by either team is gone for the series; a ban comes back next game.
  assert.equal(warn(player(8), draft(1, [pick("c0")])).comfortLeft, 7);
  assert.equal(warn(player(8), draft(1, [{ ...pick("c0"), kind: "ban" }])), null);
  const completed = [{ game_number: 1, winner: "team_a", actions: [pick("c0"), pick("c1")], team_sides: null }];
  const allComfortLocked = [{ ...completed[0], actions: [...completed[0].actions, pick("c2")] }];
  assert.deepEqual(warn(player(5), draft(2), { completed }), { level: "short", comfortLeft: 3, gamesToCover: 4 });

  assert.deepEqual(
    warn(player(3), draft(2, [{ ...pick("c0"), kind: "ban" }, pick("c1")]), { completed: allComfortLocked }),
    { level: "short", comfortLeft: 0, gamesToCover: 1 },
  );
  assert.deepEqual(
    warn(player(4), draft(5, [{ ...pick("c0"), kind: "ban" }])),
    { level: "low", comfortLeft: 3, gamesToCover: 1 },
  );
  assert.deepEqual(
    warn(player(7), draft(1, [{ ...pick("c0"), kind: "ban" }])),
    { level: "low", comfortLeft: 7, gamesToCover: 5 },
  );
  assert.deepEqual(
    warn(player(2), draft(1, [{ ...pick("c0"), kind: "ban" }, pick("c1")]), { hasPick: true }),
    { level: "short", comfortLeft: 1, gamesToCover: 4 },
  );

  // Once the player has picked, this game no longer needs covering.
  assert.equal(warn(player(5), draft(2, [pick("c2")]), { completed, hasPick: true }).gamesToCover, 3);
  assert.equal(warn(player(0), draft(5), { hasPick: true }), null);

  assert.equal(warn(player(0), draft(1), { fearless: false }), null);
  assert.equal(warn(player(0, "low"), draft(1)), null);
  assert.equal(warn(player(0), draft(1), { completed }), null);
});

test("champion role filters combine lane and search and support legacy roles", () => {
  const champions = [
    { id: "aatrox", name: "Aatrox", role: null, roles: ["Top", "Mid"] },
    { id: "gragas", name: "Gragas", role: "jungle", roles: [] },
    { id: "janna", name: "Janna", role: null, roles: ["Support"] },
    { id: "unknown", name: "Unknown", role: null, roles: [] },
  ];

  assert.deepEqual(filterChampions(champions, "aat", "Mid").map(({ id }) => id), ["aatrox"]);
  assert.deepEqual(filterChampions(champions, "", "Jungle").map(({ id }) => id), ["gragas"]);
  assert.deepEqual(filterChampions(champions, "j", null).map(({ id }) => id), ["janna"]);
  assert.equal(matchesChampionFilter(champions[0], "aat", "Mid"), true);
  assert.equal(matchesChampionFilter(champions[0], "aat", "Support"), false);
  assert.equal(matchesChampionFilter(champions[1], "GRAG", "Jungle"), true);
  assert.deepEqual(getChampionRoles(champions[0]), ["Top", "Mid"]);
  assert.deepEqual(getChampionRoles(champions[1]), ["Jungle"]);
  assert.equal(hasChampionRoleData(champions), true);
  assert.equal(hasChampionRoleData([champions[3]]), false);
});
