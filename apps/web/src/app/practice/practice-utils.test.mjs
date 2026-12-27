import assert from "node:assert/strict";
import test from "node:test";

import { errorMessage, seriesLabel } from "./practice-utils.ts";

test("labels and errors are readable", () => {
  const a = { team_id: "a", name: "Alpha" };
  const b = { team_id: "b", name: "Beta" };
  assert.equal(
    seriesLabel({ team_a: a, team_b: b, event: "Test Cup", best_of: 5, scheduled_start: "2026-01-02T23:00:00Z" }),
    "Alpha vs Beta · Test Cup · Bo5 · Jan 2, 2026",
  );
  assert.equal(seriesLabel({ team_a: a, team_b: b, event: "Test Cup", best_of: null, scheduled_start: null }), "Alpha vs Beta · Test Cup");
  assert.equal(errorMessage(new Error('API 503: {"detail":"DATABASE_URL is not set."}')), "DATABASE_URL is not set.");
  assert.equal(errorMessage(new Error("API 500: Internal Server Error")), "The server returned an error (500).");
  assert.equal(errorMessage(new Error("No legal champion was found.")), "No legal champion was found.");
  assert.equal(errorMessage(new TypeError("Failed to fetch")), "The MacroMind server could not be reached.");
});
