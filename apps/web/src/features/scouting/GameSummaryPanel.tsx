"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import ConfidenceBadge from "./ConfidenceBadge";
import { api } from "@/services/api";
import type { ChampionCatalogItem, CompletedGame, ScoutingMatchup, SeriesScore, TeamId } from "@/services/api";
import { readSummaryNotes, writeSummaryNote } from "./summary-store";

type GameConfidence = { gameNumber: number; matchup?: ScoutingMatchup; error?: string };

function CoachNotes({ seriesId, gameNumber, teamNames }: {
  seriesId: number;
  gameNumber: number;
  teamNames: Record<TeamId, string>;
}) {
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const noteId = `summary-notes-${seriesId}-${gameNumber}`;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        setNotes(readSummaryNotes(seriesId, gameNumber));
        setError(null);
      } catch (readError) {
        setError(readError instanceof Error ? readError.message : "Coach notes are unavailable.");
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [gameNumber, seriesId]);

  function changeNotes(value: string) {
    setNotes(value);
    try {
      writeSummaryNote(seriesId, gameNumber, value);
      setError(null);
    } catch (writeError) {
      setError(writeError instanceof Error ? writeError.message : "Coach notes could not be saved.");
    }
  }

  return (
    <>
      {error ? <p className="text-[10px] text-rose-200" role="alert">{error}</p> : null}
      <label className="block space-y-1.5 text-[11px] font-medium text-slate-300" htmlFor={noteId}>
        Coach notes · {teamNames.team_a} vs {teamNames.team_b}
        <textarea
          aria-label={`Coach notes for ${teamNames.team_a} versus ${teamNames.team_b}, game ${gameNumber}`}
          className="min-h-24 w-full resize-y rounded border border-slate-700 bg-[#050d19] px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-[#c8aa6e] focus:ring-2 focus:ring-[#c8aa6e]/30"
          id={noteId}
          maxLength={5000}
          onChange={(event) => changeNotes(event.target.value)}
          placeholder="Add a coaching note for this game…"
          value={notes}
        />
      </label>
    </>
  );
}

function DraftActions({
  game,
  teamId,
  kind,
  championNames,
}: {
  game: CompletedGame;
  teamId: TeamId;
  kind: "pick" | "ban";
  championNames: Map<string, string>;
}) {
  const actions = game.actions.filter((action) => action.team_id === teamId && action.kind === kind);
  return (
    <p className="text-[10px] leading-4 text-slate-400">
      <span className="font-semibold text-slate-300">{kind === "pick" ? "Picks" : "Bans"}: </span>
      {actions.length ? actions.map((action) => championNames.get(action.champion_id) ?? action.champion_id).join(", ") : "—"}
    </p>
  );
}

export default function GameSummaryPanel({
  seriesId,
  teamNames,
  gridTeamIds,
  completedGames,
  championCatalog,
  loading,
  onRefresh,
}: {
  seriesId: number | null;
  teamNames: Record<TeamId, string>;
  gridTeamIds: Record<TeamId, string | null>;
  completedGames: CompletedGame[];
  championCatalog: ChampionCatalogItem[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [confidenceResult, setConfidenceResult] = useState<{ key: string; games: GameConfidence[] } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const games = useMemo(
    () => [...completedGames].sort((left, right) => left.game_number - right.game_number),
    [completedGames],
  );
  const championNames = useMemo(() => new Map(championCatalog.map((champion) => [champion.id, champion.name])), [championCatalog]);
  const runningScores = useMemo(() => {
    const scores = new Map<number, SeriesScore>();
    let teamA = 0;
    let teamB = 0;
    for (const game of games) {
      if (game.winner === "team_a") teamA += 1;
      else teamB += 1;
      scores.set(game.game_number, { team_a: teamA, team_b: teamB });
    }
    return scores;
  }, [games]);
  const confidenceKey = seriesId !== null && gridTeamIds.team_a && gridTeamIds.team_b && gridTeamIds.team_a !== gridTeamIds.team_b
    ? JSON.stringify([
        seriesId,
        gridTeamIds.team_a,
        gridTeamIds.team_b,
        games.map((game) => [game.game_number, game.team_sides?.team_a ?? null]),
      ])
    : null;
  const currentConfidence = confidenceResult?.key === confidenceKey ? confidenceResult.games : null;

  useEffect(() => {
    if (!confidenceKey || !gridTeamIds.team_a || !gridTeamIds.team_b) return;
    let active = true;
    void Promise.all(
      games.map(async (game): Promise<GameConfidence> => {
        try {
          const matchup = await api.getScoutingMatchup({
            team_a_id: gridTeamIds.team_a!,
            team_b_id: gridTeamIds.team_b!,
            game_number: game.game_number,
            ...(game.team_sides?.team_a ? { team_a_side: game.team_sides.team_a } : {}),
          });
          return { gameNumber: game.game_number, matchup };
        } catch (error) {
          return {
            gameNumber: game.game_number,
            error: error instanceof Error ? error.message : "Situational confidence is unavailable.",
          };
        }
      }),
    ).then((results) => {
      if (active) setConfidenceResult({ key: confidenceKey, games: results });
    });
    return () => {
      active = false;
    };
  }, [confidenceKey, games, gridTeamIds.team_a, gridTeamIds.team_b]);

  const refresh = useCallback(async () => {
    if (seriesId === null) return;
    setRefreshing(true);
    setRefreshError(null);
    try {
      await onRefresh();
    } catch (error) {
      setRefreshError(error instanceof Error ? error.message : "The saved series draft could not be refreshed.");
    } finally {
      setRefreshing(false);
    }
  }, [onRefresh, seriesId]);

  useEffect(() => {
    if (seriesId === null) return;
    const handleFocus = () => void refresh();
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [refresh, seriesId]);

  const confidenceByGame = new Map((currentConfidence ?? []).map((item) => [item.gameNumber, item]));

  return (
    <aside aria-labelledby="summaries-title" className="rounded-lg border border-[#c8aa6e] bg-[#091428]/95 p-5 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-[#f0dfb8]" id="summaries-title">Game summaries</h2>
          <p className="mt-1 text-xs text-slate-500">Official Planner completions · What-If drafts are excluded</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-slate-700 px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-400">
            {games.length} games
          </span>
          <button
            className="rounded border border-slate-600 px-2.5 py-1.5 text-[10px] font-semibold text-slate-200 hover:border-[#c8aa6e] disabled:opacity-50"
            disabled={seriesId === null || refreshing || loading}
            onClick={() => void refresh()}
            type="button"
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
          {seriesId !== null ? (
            <Link className="rounded border border-slate-600 px-2.5 py-1.5 text-[10px] text-slate-300 hover:border-teal-300" href={`/series-planner?seriesId=${seriesId}`}>
              Planner
            </Link>
          ) : null}
        </div>
      </header>

      <p className="mt-3 text-[11px] leading-5 text-slate-500">
        Official games come from the shared saved series draft. Coach notes remain local to this browser and game.
      </p>
      {refreshError ? <p className="mt-3 text-xs text-rose-200" role="alert">{refreshError}</p> : null}
      {loading ? <p className="mt-4 text-xs text-slate-300" role="status">Loading the saved series draft…</p> : null}
      {!loading && seriesId === null ? (
        <p className="mt-4 rounded-md border border-slate-800 bg-[#06101f] p-4 text-xs leading-5 text-slate-400" role="status">
          Open this report from a series to view its shared completed-game summaries.
        </p>
      ) : null}
      {!loading && seriesId !== null && games.length === 0 ? (
        <p className="mt-4 rounded-md border border-slate-800 bg-[#06101f] p-4 text-xs leading-5 text-slate-400" role="status">
          No official games are saved in this series draft yet. What-If drafts never create summaries.
        </p>
      ) : null}

      {games.length > 0 ? (
        <ol aria-label="Completed game summaries in chronological order" className="mt-4 space-y-3">
          {games.map((game) => {
            const score = runningScores.get(game.game_number) ?? { team_a: 0, team_b: 0 };
            const confidence = confidenceByGame.get(game.game_number);
            const contextFallback = confidence?.matchup
              ? confidence.matchup.team_a.context_fallback || confidence.matchup.team_b.context_fallback
              : false;
            return (
              <li key={`${seriesId}-${game.game_number}`}>
                <details className="group rounded-md border border-slate-800 bg-[#06101f]">
                  <summary className="cursor-pointer list-none rounded-md p-3 outline-none focus-visible:ring-2 focus-visible:ring-[#c8aa6e]">
                    <span className="block text-xs font-semibold text-slate-100">Series {seriesId} · Game {game.game_number}</span>
                    <span className="mt-1 block break-words text-[11px] text-slate-400">
                      {teamNames.team_a} {score.team_a}–{score.team_b} {teamNames.team_b} · Winner: {teamNames[game.winner]}
                    </span>
                    <span aria-hidden="true" className="mt-2 block text-[10px] text-slate-500 group-open:hidden">Expand summary</span>
                    <span aria-hidden="true" className="mt-2 hidden text-[10px] text-slate-500 group-open:block">Collapse summary</span>
                  </summary>
                  <div className="space-y-3 border-t border-slate-800 px-3 py-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      {(["team_a", "team_b"] as const).map((teamId) => (
                        <section className="space-y-1.5 rounded border border-slate-800 p-2" key={teamId}>
                          <h3 className="text-[11px] font-semibold text-slate-200">{teamNames[teamId]}</h3>
                          <DraftActions championNames={championNames} game={game} kind="pick" teamId={teamId} />
                          <DraftActions championNames={championNames} game={game} kind="ban" teamId={teamId} />
                        </section>
                      ))}
                    </div>
                    {confidence?.matchup ? (
                      <div className="space-y-1">
                        <p className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                          Situational confidence
                          <ConfidenceBadge
                            tier={confidence.matchup.matchup_confidence.tier}
                            sampleSize={confidence.matchup.matchup_confidence.sample_size}
                          />
                        </p>
                        {contextFallback ? <p className="text-[10px] text-amber-100">A context slice had fewer than 5 complete games; overall tendencies were used for that team.</p> : null}
                      </div>
                    ) : (
                      <p className="text-[10px] text-slate-500">
                        {confidence?.error ?? (
                          gridTeamIds.team_a && gridTeamIds.team_b && gridTeamIds.team_a !== gridTeamIds.team_b
                            ? "Loading situational confidence…"
                            : "Situational confidence unavailable until two distinct GRID teams are selected."
                        )}
                      </p>
                    )}
                    <CoachNotes gameNumber={game.game_number} seriesId={seriesId ?? 0} teamNames={teamNames} />
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
      ) : null}
    </aside>
  );
}
