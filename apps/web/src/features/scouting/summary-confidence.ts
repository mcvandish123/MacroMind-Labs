import type {
  ScoutingConfidence,
  ScoutingConfidenceTier,
  ScoutingReportResponse,
  ScoutingTeamsResponse,
} from "@/services/api";

type SummaryTeamNames = { team_a: string; team_b: string };

type ConfidenceDependencies = {
  getTeams: () => Promise<ScoutingTeamsResponse>;
  getReport: (teamId: string) => Promise<ScoutingReportResponse>;
};

const UNAVAILABLE_CONFIDENCE: ScoutingConfidence = {
  tier: "insufficient_data",
  sample_size: 0,
  methodology: "Historical GRID teams could not be uniquely matched to both Planner teams.",
};

function uniqueTeamId(teams: ScoutingTeamsResponse["teams"], teamName: string): string | null {
  const normalizedName = teamName.trim().toLowerCase();
  if (!normalizedName) return null;
  const matches = teams.filter((team) => team.name?.trim().toLowerCase() === normalizedName);
  return matches.length === 1 ? matches[0].team_id : null;
}

function tierForSampleSize(sampleSize: number): ScoutingConfidenceTier {
  if (sampleSize >= 50) return "high";
  if (sampleSize >= 20) return "medium";
  if (sampleSize >= 5) return "low";
  return "insufficient_data";
}

export async function getScoutingSummaryConfidence(
  teamNames: SummaryTeamNames,
  dependencies: ConfidenceDependencies,
): Promise<ScoutingConfidence> {
  try {
    const directory = await dependencies.getTeams();
    if (directory.status === "unavailable" || directory.teams.length === 0) {
      return UNAVAILABLE_CONFIDENCE;
    }

    const teamAId = uniqueTeamId(directory.teams, teamNames.team_a);
    const teamBId = uniqueTeamId(directory.teams, teamNames.team_b);
    if (!teamAId || !teamBId || teamAId === teamBId) return UNAVAILABLE_CONFIDENCE;

    const reports = await Promise.all([
      dependencies.getReport(teamAId),
      dependencies.getReport(teamBId),
    ]);
    if (reports.some((report) => report.status === "unavailable" || report.status === "empty")) {
      return UNAVAILABLE_CONFIDENCE;
    }

    const sampleSize = Math.min(
      ...reports.flatMap((report) => [
        report.pick_confidence.sample_size,
        report.ban_confidence.sample_size,
      ]),
    );
    return {
      tier: tierForSampleSize(sampleSize),
      sample_size: sampleSize,
      methodology:
        "Uses the smallest eligible historical pick or ban sample across both uniquely matched teams; tiers describe sample size, not calibrated certainty.",
    };
  } catch {
    return UNAVAILABLE_CONFIDENCE;
  }
}
