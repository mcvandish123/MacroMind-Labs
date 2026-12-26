import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyRecentChanges,
  confidenceBadgeText,
  describeRecentChange,
  gamesNewestFirst,
  recentChangeClass,
  seriesScore,
  situationSegments,
  tierTone,
} from "./report-view-model.ts";

function change(overrides) {
  return {
    kind: "pick",
    champion_id: "Ahri",
    champion_name: "Ahri",
    recent_count: 2,
    previous_count: 2,
    recent_games: 10,
    previous_games: 10,
    recent_rate: 0.2,
    previous_rate: 0.2,
    rate_delta: 0,
    ...overrides,
  };
}

function observation(championId, count, denominator) {
  return {
    champion_id: championId,
    champion_name: championId,
    count,
    denominator,
    rate: denominator ? count / denominator : 0,
    rate_low: 0,
    rate_high: 1,
    sample_size: denominator,
    confidence: "low",
  };
}

function slice(key, label, completeGames, picks) {
  return {
    key,
    label,
    filter_matched_team_games: completeGames,
    complete_draft_games: completeGames,
    picks,
    bans: [],
    confidence: { tier: "low", sample_size: completeGames, methodology: "" },
  };
}

test("recent changes are classified as new, shift or dropped from backend counts", () => {
  const items = [
    change({ champion_id: "Taliyah", champion_name: "Taliyah", recent_count: 2, previous_count: 0, rate_delta: 0.2 }),
    change({ champion_id: "Zeri", champion_name: "Zeri", recent_count: 5, previous_count: 0, rate_delta: 0.5 }),
    change({ champion_id: "Renekton", champion_name: "Renekton", recent_count: 0, previous_count: 4, rate_delta: -0.4 }),
    change({ kind: "ban", champion_id: "Orianna", champion_name: "Orianna", recent_count: 6, previous_count: 3, rate_delta: 0.3 }),
    change({ champion_id: "Gwen", champion_name: "Gwen", recent_count: 1, previous_count: 2, rate_delta: -0.1 }),
  ];

  assert.equal(recentChangeClass(items[0]), "new");
  assert.equal(recentChangeClass(items[2]), "dropped");
  assert.equal(recentChangeClass(items[3]), "shift");
  const classes = classifyRecentChanges(items);
  assert.equal(classes.new?.champion_id, "Zeri");
  assert.equal(classes.dropped?.champion_id, "Renekton");
  assert.equal(classes.shift?.champion_id, "Orianna");
});

test("empty recent changes leave every class unavailable", () => {
  assert.deepEqual(classifyRecentChanges([]), { new: null, shift: null, dropped: null });
});

test("recent change descriptions only use the supplied counts", () => {
  const shift = change({ kind: "ban", champion_name: "Orianna", recent_count: 6, previous_count: 3, rate_delta: 0.3 });
  assert.deepEqual(describeRecentChange("shift", shift), {
    title: "Bans Orianna more",
    description: "6 of the last 10 games vs 3 of the previous 10 (+30 pp).",
  });
  const dropped = change({ champion_name: "Renekton", recent_count: 0, previous_count: 4, rate_delta: -0.4 });
  assert.equal(describeRecentChange("dropped", dropped).description, "Not picked in the last 10 games; 4 of the previous 10.");
  const fresh = change({ champion_name: null, champion_id: "Taliyah", recent_count: 2, previous_count: 0, rate_delta: 0.2 });
  assert.deepEqual(describeRecentChange("new", fresh), {
    title: "Taliyah",
    description: "Picked in 2 of the last 10 games; none in the previous 10.",
  });
});

test("situation segments are rate-normalized and keep exact counts", () => {
  const group = {
    dimension: "game_number",
    unknown_games: 0,
    slices: [
      slice("1", "Game 1", 20, [observation("Ahri", 10, 20)]),
      slice("2", "Game 2", 10, [observation("Ahri", 5, 10)]),
      slice("3", "Game 3", 4, []),
    ],
  };

  const segments = situationSegments("Ahri", "pick", group);

  assert.deepEqual(segments.map((segment) => segment.widthPct), [50, 50, 0]);
  assert.deepEqual(segments.map((segment) => [segment.count, segment.denominator]), [[10, 20], [5, 10], [0, 4]]);
  assert.deepEqual(segments.map((segment) => segment.label), ["Game 1", "Game 2", "Game 3"]);
});

test("situation segments with no occurrences have zero width", () => {
  const group = {
    dimension: "side",
    unknown_games: 1,
    slices: [slice("blue", "Blue side", 3, [observation("Ahri", 0, 3)]), slice("red", "Red side", 0, [])],
  };

  const segments = situationSegments("Ahri", "ban", group);

  assert.deepEqual(segments.map((segment) => segment.widthPct), [0, 0]);
  assert.deepEqual(segments.map((segment) => segment.denominator), [3, 0]);
});

test("series score and newest-first order come from completed games", () => {
  const games = [
    { game_number: 1, winner: "team_b", actions: [], team_sides: null },
    { game_number: 3, winner: "team_b", actions: [], team_sides: null },
    { game_number: 2, winner: "team_a", actions: [], team_sides: null },
  ];

  assert.deepEqual(seriesScore(games), { team_a: 1, team_b: 2 });
  assert.deepEqual(seriesScore([]), { team_a: 0, team_b: 0 });
  assert.deepEqual(gamesNewestFirst(games).map((game) => game.game_number), [3, 2, 1]);
  assert.deepEqual(games.map((game) => game.game_number), [1, 3, 2]);
});

test("confidence tiers map to Figma tones and badge text", () => {
  assert.equal(tierTone("high"), "teal");
  assert.equal(tierTone("medium"), "gold");
  assert.equal(tierTone("low"), "red");
  assert.equal(tierTone("insufficient_data"), "slate");
  assert.equal(confidenceBadgeText({ tier: "low", sample_size: 12 }), "Low · 12 games");
  assert.equal(confidenceBadgeText({ tier: "insufficient_data", sample_size: 1 }), "Insufficient · 1 game");
});
