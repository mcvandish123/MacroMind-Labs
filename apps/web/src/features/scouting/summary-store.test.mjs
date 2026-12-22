import assert from "node:assert/strict";
import test from "node:test";

import {
  readSummaryNotes,
  SCOUTING_SUMMARY_NOTES_STORAGE_KEY,
  writeSummaryNote,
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

test("coach notes persist independently by series and game", () => {
  const storage = new MemoryStorage();

  writeSummaryNote(12, 1, "Review first rotation", storage);
  writeSummaryNote(12, 2, "Track the second-game adaptation", storage);
  writeSummaryNote(13, 1, "New series", storage);

  assert.equal(readSummaryNotes(12, 1, storage), "Review first rotation");
  assert.equal(readSummaryNotes(12, 2, storage), "Track the second-game adaptation");
  assert.equal(readSummaryNotes(13, 1, storage), "New series");
  assert.equal(readSummaryNotes(13, 2, storage), "");
});

test("legacy browser summary records migrate notes without retaining summaries", () => {
  const storage = new MemoryStorage();
  storage.setItem(
    "macromind.scouting.game-summaries.v1",
    JSON.stringify([
      { series_id: 8, game_number: 2, notes: "Keep this note", completed_game: { winner: "team_a" } },
      { series_id: 8, game_number: 3, notes: 42 },
    ]),
  );

  assert.equal(readSummaryNotes(8, 2, storage), "Keep this note");
  assert.equal(readSummaryNotes(8, 3, storage), "");
  assert.deepEqual(JSON.parse(storage.getItem(SCOUTING_SUMMARY_NOTES_STORAGE_KEY)), { "8-2": "Keep this note" });
});

test("coach notes reject invalid game keys and overlong text", () => {
  const storage = new MemoryStorage();
  assert.throws(() => writeSummaryNote(0, 1, "invalid", storage), /valid series and game/);
  assert.throws(() => writeSummaryNote(1, 1, "x".repeat(5001), storage), /5000 characters/);
});
