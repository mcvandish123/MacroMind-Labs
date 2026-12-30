"use client";

import { useEffect, useState } from "react";

import ConfidenceBadge from "@/features/scouting/ConfidenceBadge";
import { api, type ChampionCatalogItem, type CompletedGame, type DraftState, type TeamFirstPicks, type TeamId, type TeamPools } from "@/services/api";
import { DRAFT_ROLES, getPoolWarning, getRolePick, SCENARIO_BRANCHES, type DraftRole, type ScenarioBranch, type ScenarioSnapshots } from "../planner-state";

import ScoutingInsightsPanel from "./ScoutingInsightsPanel";

const TEAM_IDS: TeamId[] = ["team_a", "team_b"];
const BRANCH_LABELS: Record<ScenarioBranch, string> = {
  scenario_a: "Scenario A",
  scenario_b: "Scenario B",
  scenario_c: "Scenario C",
};

function OpponentFirstPick({ enabled, teamId, teamName }: { enabled: boolean; teamId: string | null; teamName: string }) {
  const [loadResult, setLoadResult] = useState<{
    teamId: string;
    firstPicks?: TeamFirstPicks;
    error?: boolean;
  } | null>(null);
  const currentResult = loadResult?.teamId === teamId ? loadResult : null;

  useEffect(() => {
    if (!enabled || !teamId || loadResult?.teamId === teamId) return;
    let active = true;
    api
      .getTeamFirstPicks(teamId)
      .then((firstPicks) => active && setLoadResult({ teamId, firstPicks }))
      .catch(() => active && setLoadResult({ teamId, error: true }));
    return () => {
      active = false;
    };
  }, [enabled, loadResult?.teamId, teamId]);

  if (!enabled || !teamId) return null;

  return (
    <div className="mb-2 rounded border border-[#785A28]/70 bg-[#010A13] p-3 text-[10px] leading-4 text-[#A09B8C]">
      {!currentResult ? (
        <p role="status">Loading first picks…</p>
      ) : currentResult.error || !currentResult.firstPicks?.champions.length ? (
        <p role="status">First-pick data is unavailable for {teamName}.</p>
      ) : (
        <>
          <p className="font-semibold text-[#F0E6D2]">{teamName} opens with {currentResult.firstPicks.champions[0].name}</p>
          <p className="mt-1">Their first pick in {currentResult.firstPicks.champions[0].games} of their last {currentResult.firstPicks.games} games</p>
          <div className="mt-1"><ConfidenceBadge tier={currentResult.firstPicks.confidence} sampleSize={currentResult.firstPicks.games} /></div>
        </>
      )}
    </div>
  );
}

export default function LiveInsightsPanel({
  open,
  onClose,
  seriesId,
  teamNames,
  teamPools,
  champions,
  gridTeamIds,
  draft,
  completedGames,
  officialCompletedGames,
  fearless,
  bestOf,
  scenarioSnapshots,
}: {
  open: boolean;
  onClose: () => void;
  seriesId: number;
  teamNames: Record<TeamId, string>;
  teamPools: Record<TeamId, TeamPools | null>;
  champions: ChampionCatalogItem[];
  gridTeamIds: Record<TeamId, string | null>;
  draft: DraftState;
  completedGames: CompletedGame[];
  officialCompletedGames: CompletedGame[];
  fearless: boolean;
  bestOf: number;
  scenarioSnapshots: ScenarioSnapshots;
}) {
  const warnings = TEAM_IDS.flatMap((teamId) => {
    const pools = teamPools[teamId];
    if (!pools) return [];
    return pools.players.flatMap((player) => {
      const role = player.role;
      if (!role) return [];
      const draftRole = DRAFT_ROLES.find((candidate) => candidate.toLocaleLowerCase() === role.toLocaleLowerCase());
      const warning = getPoolWarning(
        player,
        Boolean(draftRole && getRolePick(draft, teamId, draftRole as DraftRole)),
        draft,
        completedGames,
        fearless,
        bestOf,
      );
      return warning ? [{ teamName: teamNames[teamId], playerName: player.name, role, ...warning }] : [];
    });
  });
  const poolsAvailable = TEAM_IDS.some((teamId) => teamPools[teamId] !== null);

  return (
    <aside
      aria-hidden={!open}
      aria-label="Live insights"
      className="absolute inset-y-0 right-0 z-30 flex w-full flex-col border border-[#C8AA6E] bg-[#091428] shadow-[-18px_0_45px_rgba(0,0,0,0.5)] sm:w-[min(42%,390px)]"
      hidden={!open}
      id="live-insights-panel"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#785A28]/70 px-4 py-3">
        <h2 className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#F0E6D2]" id="live-insights-title">
          <span aria-hidden="true" className="mr-2 text-[#C8AA6E]">✧</span>Live Insights
        </h2>
        <button
          aria-label="Close Live Insights"
          className="flex h-8 w-8 items-center justify-center rounded border border-[#785A28] bg-[#010A13] text-base text-[#F0E6D2] hover:border-[#C8AA6E] focus-visible:outline-2 focus-visible:outline-[#C8AA6E]"
          onClick={onClose}
          type="button"
        >
          ×
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <section className="rounded border border-[#785A28]/70 bg-[#010A13] p-3">
          <h3 className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C8AA6E]">Draft outlook · planning estimate</h3>
          <p className="mt-2 text-[10px] leading-4 text-[#A09B8C]">No calibrated outcome estimate is available. This panel does not infer a win probability.</p>
          <p className="mt-2 text-[10px] text-teal-300" role="status">Game {draft.game_number} · {draft.actions.length} of 20 draft actions</p>
        </section>

        <section aria-labelledby="live-warning-title">
          <h3 className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[#C8AA6E]" id="live-warning-title">Warnings</h3>
          {!poolsAvailable ? (
            <p className="rounded border border-[#785A28]/70 bg-[#010A13] p-3 text-[10px] leading-4 text-[#A09B8C]" role="status">
              Player pool data is unavailable, so no pool warnings can be calculated.
            </p>
          ) : warnings.length === 0 ? (
            <p className="rounded border border-[#785A28]/70 bg-[#010A13] p-3 text-[10px] leading-4 text-[#A09B8C]" role="status">
              No current Fearless pool warning from the available player data.
            </p>
          ) : (
            <ul className="space-y-2">
              {warnings.map((warning) => (
                <li className="rounded border border-[#785A28]/80 bg-[#010A13] p-3" key={`${warning.teamName}-${warning.role}`}>
                  <p className="text-[10px] font-semibold text-amber-300">⚠ {warning.teamName} · {warning.role} pool {warning.level === "short" ? "may be short" : "is running low"}</p>
                  <p className="mt-1 text-[9px] leading-4 text-[#A09B8C]">{warning.playerName}: {warning.comfortLeft} comfort champions for {warning.gamesToCover} games to cover.</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="live-scouting-title">
          <h3 className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[#C8AA6E]" id="live-scouting-title">Scouting</h3>
          <OpponentFirstPick enabled={open} teamId={gridTeamIds.team_b} teamName={teamNames.team_b} />
          <ScoutingInsightsPanel
            champions={champions}
            compact
            completedGames={completedGames}
            draft={draft}
            enabled={open}
            fearless={fearless}
            gridTeamIds={gridTeamIds}
            seriesId={seriesId}
            teamNames={teamNames}
          />
        </section>

        <section className="rounded border border-[#785A28]/70 bg-[#010A13] p-3">
          <h3 className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C8AA6E]">Coach&apos;s saved plan</h3>
          <ul className="mt-2 space-y-1.5 text-[10px]">
            {SCENARIO_BRANCHES.map((branch) => {
              const scenario = scenarioSnapshots[branch];
              return (
                <li className="flex items-center justify-between gap-2" key={branch}>
                  <span>{BRANCH_LABELS[branch]}</span>
                  <span className={scenario ? "text-teal-300" : "text-[#A09B8C]"}>
                    {scenario ? `${scenario.draft.actions.length} actions in current plan` : "Not created"}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-[9px] text-[#A09B8C]">Scenario state is shown as saved by the planner; no extra recommendations are generated.</p>
        </section>

        <section className="rounded border border-[#785A28]/70 bg-[#010A13] p-3">
          <h3 className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C8AA6E]">Previous games</h3>
          {officialCompletedGames.length === 0 ? (
            <p className="mt-2 text-[10px] text-[#A09B8C]">No completed games saved to this series draft.</p>
          ) : (
            <ol className="mt-2 space-y-2">
              {officialCompletedGames.map((game) => {
                const won = game.winner === "team_a";
                return (
                  <li className="flex items-center justify-between gap-2 border-b border-[#785A28]/30 pb-1.5 text-[10px]" key={game.game_number}>
                    <span className="text-[#A09B8C]">Game {game.game_number} · {getWinnerName(game.winner, teamNames)}</span>
                    <span className={won ? "font-bold text-teal-300" : "font-bold text-[#A09B8C]"}>{won ? "WIN" : "LOSS"}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    </aside>
  );
}

function getWinnerName(winner: TeamId, teamNames: Record<TeamId, string>): string {
  return teamNames[winner];
}