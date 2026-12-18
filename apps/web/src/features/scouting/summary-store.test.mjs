import assert from "node:assert/strict";
import test from "node:test";

import {
  readScoutingSummaries,
  updateScoutingSummaryNotes,
  upsertScoutingSummary,
} from "./summary-store.ts";

class MemoryStorage {
  values = new Map();

  getItem(key) {
    return this.values.get(key) ?? null;
  }

  setItem(key, value) {
    this.values.set(key, value);
  }
}

function makeSummary(seriesId, gameNumber) {
  const actions = [
    ...["team_a", "team_b"].flatMap((teamId) =>
      Array.from({ length: 5 }, (_, index) => ({
        kind: "ban",
        team_id: teamId,
        champion_id: `ban-${teamId}-${index}`,
      })),
    ),
    ...["team_a", "team_b"].flatMap((teamId) =>
      Array.from({ length: 5 }, (_, index) => ({
        kind: "pick",
        team_id: teamId,
        champion_id: `pick-${teamId}-${index}`,
      })),
    ),
  ];
  return {
    series_id: seriesId,
    game_number: gameNumber,
    completed_game: { game_number: gameNumber, winner: "team_a", actions, team_sides: null },
    score: { team_a: gameNumber, team_b: 0 },
    confidence: {
      tier: "insufficient_data",
      sample_size: 0,
      methodology: "No historical sample was available.",
    },
  };
}

test("summary upserts are idempotent, retain notes, and survive reload", () => {
  const storage = new MemoryStorage();
  const summary = makeSummary(12, 1);
  const teamNames = { team_a: "Cloud9", team_b: "Opponent" };

  upsertScoutingSummary(summary, teamNames, storage);
  updateScoutingSummaryNotes(12, 1, "Review first rotation", storage);
  upsertScoutingSummary(summary, teamNames, storage);

  const reloaded = readScoutingSummaries(storage);
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].notes, "Review first rotation");
  assert.equal(reloaded[0].team_names.team_a, "Cloud9");
});

test("summaries are ordered by series and game number", () => {
  const storage = new MemoryStorage();
  const teamNames = { team_a: "A", team_b: "B" };

  upsertScoutingSummary(makeSummary(13, 1), teamNames, storage);
  upsertScoutingSummary(makeSummary(12, 2), teamNames, storage);
  upsertScoutingSummary(makeSummary(12, 1), teamNames, storage);

  assert.deepEqual(
    readScoutingSummaries(storage).map(({ series_id, game_number }) => [series_id, game_number]),
    [[12, 1], [12, 2], [13, 1]],
  );
});
