"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import ConfidenceBadge from "@/features/scouting/ConfidenceBadge";
import { api } from "@/services/api";
import type {
  ChampionCatalogItem,
  ChampionObservation,
  CompletedGame,
  DraftState,
  MatchupTeamInsights,
  MatchupTeamSlice,
  ScoutingMatchup,
  TeamId,
} from "@/services/api";
import { getChampionAvailability, type ChampionAvailability } from "../planner-state";

const AVAILABILITY_LABEL: Record<ChampionAvailability, string> = {
  available: "Available",
  banned: "Banned",
  picked: "Picked",
  fearless_locked: "Fearless-locked",
};

function ObservationList({
  title,
  observations,
  championNames,
  knownChampionIds,
  draft,
  completedGames,
  fearless,
}: {
  title: string;
  observations: ChampionObservation[];
  championNames: Map<string, string>;
  knownChampionIds: Set<string>;
  draft: DraftState;
  completedGames: CompletedGame[];
  fearless: boolean;
}) {
  const top = observations.slice(0, 5);
  return (
    <section className="min-w-0 rounded-lg border border-slate-800 bg-[#050d19] p-3">
      <h4 className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-300">{title}</h4>
      {top.length === 0 ? (
        <p className="mt-2 text-[10px] leading-4 text-slate-500">No complete-draft observations in this slice.</p>
      ) : (
        <ol className="mt-2 space-y-2">
          {top.map((observation) => {
            const availability = knownChampionIds.has(observation.champion_id)
              ? AVAILABILITY_LABEL[
                  getChampionAvailability(observation.champion_id, draft, completedGames, fearless)
                ]
              : "Availability unknown";
            return (
              <li className="min-w-0 border-b border-slate-800 pb-2 last:border-0 last:pb-0" key={observation.champion_id}>
                <div className="flex min-w-0 items-center justify-between gap-2 text-[11px]">
                  <span className="truncate font-medium text-slate-100" title={observation.champion_name ?? observation.champion_id}>
                    {observation.champion_name ?? championNames.get(observation.champion_id) ?? observation.champion_id}
                  </span>
                  <span className="shrink-0 tabular-nums text-amber-100">
                    {Math.round(observation.rate * 100)}% · {observation.count}/{observation.denominator}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[9px] text-slate-500">
                  <span>95% Wilson: {Math.round(observation.rate_low * 100)}–{Math.round(observation.rate_high * 100)}%</span>
                  <span className={availability === "Available" ? "text-teal-200" : "text-amber-200"}>{availability}</span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function TeamInsights({
  team,
  label,
  matchup,
  shownSlice,
  draft,
  completedGames,
  fearless,
  championNames,
  knownChampionIds,
}: {
  team: MatchupTeamInsights;
  label: string;
  matchup: ScoutingMatchup;
  shownSlice: MatchupTeamSlice;
  draft: DraftState;
  completedGames: CompletedGame[];
  fearless: boolean;
  championNames: Map<string, string>;
  knownChampionIds: Set<string>;
}) {
  return (
    <section className="min-w-0 rounded-lg border border-slate-800 bg-[#091629] p-3">
      <header className="mb-3">
        <h3 className="truncate text-xs font-bold text-white" title={label}>{label}</h3>
        <p className="mt-1 text-[9px] text-slate-500">
          GRID {team.team_id} · {team.side ? `${team.side} side` : "side not set"} · Game {matchup.game_number ?? "any"}
        </p>
      </header>
      <div className="mb-3 flex flex-wrap gap-1.5">
        <span className="text-[9px] uppercase tracking-wider text-slate-500">Context</span>
        <ConfidenceBadge tier={team.context.confidence.tier} sampleSize={team.context.confidence.sample_size} />
        <span className="text-[9px] uppercase tracking-wider text-slate-500">Overall</span>
        <ConfidenceBadge tier={team.overall.confidence.tier} sampleSize={team.overall.confidence.sample_size} />
        <span className="text-[9px] uppercase tracking-wider text-slate-500">Recent</span>
        <ConfidenceBadge tier={team.recent_confidence.tier} sampleSize={team.recent_confidence.sample_size} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <ObservationList
          championNames={championNames}
          completedGames={completedGames}
          draft={draft}
          fearless={fearless}
          knownChampionIds={knownChampionIds}
          observations={shownSlice.picks}
          title="Top picks"
        />
        <ObservationList
          championNames={championNames}
          completedGames={completedGames}
          draft={draft}
          fearless={fearless}
          knownChampionIds={knownChampionIds}
          observations={shownSlice.bans}
          title="Top bans"
        />
      </div>
    </section>
  );
}

export default function ScoutingInsightsPanel({
  seriesId,
  teamNames,
  gridTeamIds,
  draft,
  completedGames,
  fearless,
  champions,
  compact = false,
  enabled = true,
}: {
  seriesId: number;
  teamNames: Record<TeamId, string>;
  gridTeamIds: Record<TeamId, string | null>;
  draft: DraftState;
  completedGames: CompletedGame[];
  fearless: boolean;
  champions: ChampionCatalogItem[];
  compact?: boolean;
  enabled?: boolean;
}) {
  const teamAId = gridTeamIds.team_a;
  const teamBId = gridTeamIds.team_b;
  const gameNumber = draft.game_number;
  const teamASide = draft.team_sides?.team_a;
  const requestKey = teamAId && teamBId && teamAId !== teamBId
    ? JSON.stringify([teamAId, teamBId, gameNumber, teamASide ?? null])
    : null;
  const [loadResult, setLoadResult] = useState<{
    requestKey: string;
    matchup?: ScoutingMatchup;
    error?: string;
  } | null>(null);
  const championNames = useMemo(() => new Map(champions.map((champion) => [champion.id, champion.name])), [champions]);
  const knownChampionIds = useMemo(() => new Set(champions.map((champion) => champion.id)), [champions]);
  const currentResult = loadResult?.requestKey === requestKey ? loadResult : null;
  const isLoading = requestKey !== null && currentResult === null;

  useEffect(() => {
    if (!enabled || !requestKey || !teamAId || !teamBId || loadResult?.requestKey === requestKey) return;
    let active = true;
    api
      .getScoutingMatchup({
        team_a_id: teamAId,
        team_b_id: teamBId,
        game_number: gameNumber,
        ...(teamASide ? { team_a_side: teamASide } : {}),
      })
      .then((matchup) => active && setLoadResult({ requestKey, matchup }))
      .catch((error) => {
        if (active) {
          setLoadResult({
            requestKey,
            error: error instanceof Error ? error.message : "Unable to load GRID scouting insights.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [enabled, gameNumber, loadResult?.requestKey, requestKey, teamAId, teamASide, teamBId]);

  const matchup = currentResult?.matchup ?? null;
  const teamASlice = matchup?.team_a.context_fallback ? matchup.team_a.overall : matchup?.team_a.context;
  const teamBSlice = matchup?.team_b.context_fallback ? matchup.team_b.overall : matchup?.team_b.context;
  const fallbackTeams = matchup
    ? [
        ...(matchup.team_a.context_fallback ? [teamNames.team_a] : []),
        ...(matchup.team_b.context_fallback ? [teamNames.team_b] : []),
      ]
    : [];

  return (
    <section
      aria-labelledby="scouting-insights-title"
      className={compact ? "rounded-md border border-[#785A28]/80 bg-[#071120] p-3" : "rounded-xl border border-teal-300/30 bg-[#091629] p-4"}
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className={`font-display text-xs font-bold uppercase tracking-[0.24em] ${compact ? "text-[#C8AA6E]" : "text-teal-100"}`} id="scouting-insights-title">
            Scouting insights
          </h2>
          <p className="mt-1 text-[10px] text-slate-400">Complete GRID drafts · sample-size confidence, not win probabilities.</p>
        </div>
        <Link
          className="rounded border border-teal-300/40 px-2.5 py-1.5 text-[10px] font-semibold text-teal-100 hover:bg-teal-950/40 focus-visible:outline-2 focus-visible:outline-teal-300"
          href={`/scouting?seriesId=${seriesId}`}
        >
          Open full Scout Report
        </Link>
      </header>

      {isLoading ? (
        <p aria-live="polite" className="mt-3 rounded border border-slate-800 bg-[#050d19] p-4 text-xs text-slate-300" role="status">
          Loading matchup tendencies for Game {gameNumber}…
        </p>
      ) : !requestKey ? (
        <p className="mt-3 rounded border border-amber-300/30 bg-amber-950/20 p-4 text-xs leading-5 text-amber-100" role="status">
          Choose distinct GRID teams for both series sides to load matchup insights.
        </p>
      ) : currentResult?.error ? (
        <p className="mt-3 rounded border border-amber-300/30 bg-amber-950/20 p-4 text-xs leading-5 text-amber-100" role="status">
          Scouting insights are unavailable; the Planner remains usable. {currentResult.error}
        </p>
      ) : matchup?.status === "unavailable" || matchup?.status === "empty" ? (
        <p className="mt-3 rounded border border-amber-300/30 bg-amber-950/20 p-4 text-xs leading-5 text-amber-100" role="status">
          Historical GRID scouting data is unavailable for this matchup. {matchup.warnings[0] ?? "No matching complete game history was found."}
        </p>
      ) : matchup && teamASlice && teamBSlice ? (
        <>
          {matchup.status === "partial" ? (
            <p className="mt-3 rounded border border-amber-300/30 bg-amber-950/20 px-3 py-2 text-[10px] leading-4 text-amber-100" role="status">
              GRID coverage is partial; available complete-draft observations are shown.
            </p>
          ) : null}
          {fallbackTeams.length > 0 ? (
            <p className="mt-3 rounded border border-amber-300/30 bg-amber-950/20 px-3 py-2 text-[10px] leading-4 text-amber-100" role="status">
              Fewer than 5 complete drafts match the current game and side for {fallbackTeams.join(" and ")}; showing that team&apos;s overall slice instead.
            </p>
          ) : null}
          <p className="mt-3 rounded border border-slate-800 bg-[#050d19] px-3 py-2 text-[10px] text-slate-300">
            Head-to-head: {matchup.head_to_head.games} games · {teamNames.team_a} {matchup.head_to_head.team_a_wins}–{matchup.head_to_head.team_b_wins} {teamNames.team_b}
            <span className="ml-2 inline-flex align-middle"><ConfidenceBadge tier={matchup.head_to_head.confidence.tier} sampleSize={matchup.head_to_head.confidence.sample_size} /></span>
          </p>
          <div className={`mt-3 grid gap-3 ${compact ? "grid-cols-1" : "xl:grid-cols-2"}`}>
            <TeamInsights
              championNames={championNames}
              completedGames={completedGames}
              draft={draft}
              fearless={fearless}
              knownChampionIds={knownChampionIds}
              label={teamNames.team_a}
              matchup={matchup}
              shownSlice={teamASlice}
              team={matchup.team_a}
            />
            <TeamInsights
              championNames={championNames}
              completedGames={completedGames}
              draft={draft}
              fearless={fearless}
              knownChampionIds={knownChampionIds}
              label={teamNames.team_b}
              matchup={matchup}
              shownSlice={teamBSlice}
              team={matchup.team_b}
            />
          </div>
        </>
      ) : null}
    </section>
  );
}