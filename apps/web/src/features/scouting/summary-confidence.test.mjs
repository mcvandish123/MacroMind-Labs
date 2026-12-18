import assert from "node:assert/strict";
import test from "node:test";

import { getScoutingSummaryConfidence } from "./summary-confidence.ts";

function teamDirectory(teams) {
  return { status: "available", teams };
}

function report(teamId, sampleSize) {
  const confidence = { tier: "low", sample_size: sampleSize, methodology: "synthetic" };
  return {
    status: "available",
    team_id: teamId,
    pick_confidence: confidence,
    ban_confidence: confidence,
  };
}

test("summary confidence uses the smaller matched pick/ban sample", async () => {
  const result = await getScoutingSummaryConfidence(
    { team_a: "Cloud9", team_b: "Opponent" },
    {
      getTeams: async () =>
        teamDirectory([
          { team_id: "c9", name: "Cloud9" },
          { team_id: "opp", name: "Opponent" },
        ]),
      getReport: async (teamId) => report(teamId, teamId === "c9" ? 55 : 23),
    },
  );

  assert.equal(result.tier, "medium");
  assert.equal(result.sample_size, 23);
});

test("ambiguous team names return explicit insufficient-data confidence", async () => {
  const result = await getScoutingSummaryConfidence(
    { team_a: "Cloud9", team_b: "Opponent" },
    {
      getTeams: async () =>
        teamDirectory([
          { team_id: "c9-a", name: "Cloud9" },
          { team_id: "c9-b", name: "Cloud9" },
          { team_id: "opp", name: "Opponent" },
        ]),
      getReport: async () => {
        throw new Error("An ambiguous mapping must not fetch a report.");
      },
    },
  );

  assert.equal(result.tier, "insufficient_data");
  assert.equal(result.sample_size, 0);
});
