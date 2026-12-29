import assert from "node:assert/strict";
import test from "node:test";

import { errorMessage, seriesLabel } from "./practice-utils.ts";

test("labels are readable", () => {
  const a = { team_id: "a", name: "Alpha" };
  const b = { team_id: "b", name: "Beta" };
  assert.equal(
    seriesLabel({ team_a: a, team_b: b, event: "Test Cup", best_of: 5, scheduled_start: "2026-01-02T23:00:00Z" }),
    "Alpha vs Beta · Test Cup · Bo5 · Jan 2, 2026",
  );
  assert.equal(seriesLabel({ team_a: a, team_b: b, event: "Test Cup", best_of: null, scheduled_start: null }), "Alpha vs Beta · Test Cup");
});

const SERVER_ERROR = "Something went wrong on the server. Try again in a moment.";
const ERRORS = [
  [
    "a missing setting",
    new Error('API 503: {"detail":"DATABASE_URL is not set."}'),
    "The server is not connected to the match data yet. This needs to be set up first.",
  ],
  [
    "a database that can't be read",
    new Error('API 503: {"detail":"The GRID database could not be read."}'),
    "The match data could not be read. Try again in a moment.",
  ],
  [
    "a rejected request",
    new Error('API 422: {"detail":[{"type":"missing","loc":["query","team_id"],"msg":"Field required"}]}'),
    "The server did not accept this request. Check your choices and try again.",
  ],
  ["a server error", new Error("API 500: Internal Server Error"), SERVER_ERROR],
  ["an error page from a proxy", new Error("API 502: <html>Bad Gateway</html>"), SERVER_ERROR],
  ["no connection", new TypeError("Failed to fetch"), "The MacroMind server could not be reached."],
  ["an unknown error", undefined, "The MacroMind server could not be reached."],
  [
    "a readable message from the server",
    new Error('API 404: {"detail":"No valid games found for this series"}'),
    "No valid games found for this series",
  ],
  ["a readable message from the page", new Error("No legal champion was found."), "No legal champion was found."],
];

for (const [name, error, expected] of ERRORS) {
  test(`error message for ${name}`, () => assert.equal(errorMessage(error), expected));
}
