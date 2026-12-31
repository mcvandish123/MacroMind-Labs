"use client";

import { useCallback, useEffect, useMemo, useState, type Ref } from "react";

import { api } from "@/services/api";
import type { ChampionCatalogItem, CompletedGame, ScoutingMatchup, SeriesScore, TeamId } from "@/services/api";
import TierBadge from "./components/TierBadge";
import { BookIcon, CloseIcon } from "./components/ScoutIcons";
import { gamesNewestFirst, seriesScore } from "./report-view-model";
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
      {error ? <p className="text-[10px] text-[#F0A0A1]" role="alert">{error}</p> : null}
      <label className="block space-y-1.5 text-[11px] font-bold text-[#F0E6D2]" htmlFor={noteId}>
        Coach notes · {teamNames.team_a} vs {teamNames.team_b}
        <textarea
          aria-label={`Coach notes for ${teamNames.team_a} versus ${teamNames.team_b}, game ${gameNumber}`}
          className="min-h-20 w-full resize-y rounded border-[0.8px] border-[#785A28] bg-[#091428] px-2.5 py-2 text-xs font-normal text-[#F0E6D2] outline-none placeholder:text-[#5B5A56] focus:border-[#C8AA6E] focus:ring-2 focus:ring-[#C8AA6E]/30"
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
    <p className="text-[10px] leading-4 text-[#A09B8C]">
      <span className="font-bold text-[#F0E6D2]">{kind === "pick" ? "Picks" : "Bans"}: </span>
      {actions.length
        ? actions.map((action) => action.champion_id
            ? championNames.get(action.champion_id) ?? action.champion_id
            : "No ban").join(", ")
        : "—"}
    </p>
  );
}

function PanelMessage({ children }: { children: string }) {
  return (
    <p className="rounded-lg border border-[#785A28] bg-[#010A13] p-3 text-[11px] leading-[18px] text-[#A09B8C]" role="status">
      {children}
    </p>
  );
}

/**
 * Figma Game Summaries overlay: completed official Planner games, newest first, with the running series score,
 * matchup sample confidence and browser-local coach notes. It stays mounted while hidden to keep its state.
 */
export default function GameSummaryPanel({
  open,
  onClose,
  panelId,
  panelRef,
  seriesId,
  teamNames,
  gridTeamIds,
  completedGames,
  championCatalog,
  loading,
  onRefresh,
}: {
  open: boolean;
  onClose: () => void;
  panelId: string;
  panelRef?: Ref<HTMLElement>;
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
  const newestFirst = useMemo(() => gamesNewestFirst(games), [games]);
  const score = useMemo(() => seriesScore(games), [games]);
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
  const teamsSelected = Boolean(gridTeamIds.team_a && gridTeamIds.team_b && gridTeamIds.team_a !== gridTeamIds.team_b);

  return (
    <aside
      aria-labelledby="summaries-title"
      className="fixed inset-x-3 bottom-3 top-20 z-50 flex flex-col overflow-hidden rounded-lg border border-[#C8AA6E] bg-[#091428] shadow-2xl shadow-black/60 outline-none sm:left-auto sm:w-[360px] lg:absolute lg:bottom-auto lg:right-0 lg:top-0 lg:max-h-[min(720px,calc(100vh-2rem))]"
      hidden={!open}
      id={panelId}
      ref={panelRef}
      role="dialog"
      tabIndex={-1}
    >
      <header className="px-6 pt-6">
        <div className="flex items-center gap-3">
          <BookIcon className="shrink-0 text-[#785A28]" size={24} />
          <h2 className="min-w-0 flex-1 font-display text-xl font-bold leading-7 tracking-[0.2px] text-[#F0E6D2]" id="summaries-title">
            Game Summaries
          </h2>
          <button
            aria-label="Close game summaries"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#785A28] bg-[#010A13] text-[#F0E6D2] transition-colors hover:border-[#C8AA6E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E]"
            onClick={onClose}
            type="button"
          >
            <CloseIcon size={18} />
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] leading-[18px] text-[#F0E6D2]">
            Official Planner games, newest first. What-If drafts are excluded.
          </p>
          <button
            className="rounded border-[0.8px] border-[#785A28] px-2 py-0.5 text-[10px] font-bold leading-4 text-[#A09B8C] transition-colors hover:border-[#C8AA6E] hover:text-[#F0E6D2] focus-visible:outline-2 focus-visible:outline-[#C8AA6E] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={seriesId === null || refreshing || loading}
            onClick={() => void refresh()}
            type="button"
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        {refreshError ? <p className="mt-2 text-[11px] text-[#F0A0A1]" role="alert">{refreshError}</p> : null}
      </header>

      <div className="mt-3 min-h-0 flex-1 space-y-[11px] overflow-y-auto overscroll-contain px-6 pb-6">
        {loading ? <PanelMessage>Loading the saved series draft…</PanelMessage> : null}
        {!loading && seriesId === null ? (
          <PanelMessage>Open this report from a series to view its shared completed-game summaries.</PanelMessage>
        ) : null}
        {!loading && seriesId !== null && games.length === 0 ? (
          <PanelMessage>No official games are saved in this series draft yet. What-If drafts never create summaries.</PanelMessage>
        ) : null}

        {games.length > 0 ? (
          <>
            <div
              aria-label={`Series score: ${teamNames.team_a} ${score.team_a}, ${teamNames.team_b} ${score.team_b}`}
              className="flex items-center justify-between gap-3 rounded-lg border border-[#C89B3C] bg-[#010A13] p-3"
              role="group"
            >
              <span className="font-display text-xs font-bold uppercase leading-[18px] tracking-[1.6px] text-[#C89B3C]">Series score</span>
              <span className="font-display text-xs font-bold leading-[18px] tracking-[1.6px] tabular-nums text-[#F0E6D2]">
                {score.team_a} - {score.team_b}
              </span>
            </div>
            <ol aria-label="Completed game summaries, newest first" className="space-y-[11px]">
              {newestFirst.map((game, index) => {
                const after = runningScores.get(game.game_number) ?? { team_a: 0, team_b: 0 };
                const confidence = confidenceByGame.get(game.game_number);
                const contextFallback = confidence?.matchup
                  ? confidence.matchup.team_a.context_fallback || confidence.matchup.team_b.context_fallback
                  : false;
                return (
                  <li
                    className="space-y-2 rounded-lg border border-[#785A28] bg-[#010A13] p-3"
                    key={`${seriesId}-${game.game_number}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-xs font-bold uppercase leading-[18px] tracking-[1.6px] text-[#F0E6D2]">
                        Game {game.game_number}
                      </h3>
                      {index === 0 ? (
                        <span className="font-display text-[10px] font-bold uppercase leading-4 tracking-[1px] text-[#A09B8C]">Newest</span>
                      ) : null}
                    </div>
                    <p className="break-words text-xs font-bold uppercase leading-[18px] text-[#C8AA6E]">
                      {teamNames.team_a} vs. {teamNames.team_b}
                    </p>
                    {confidence?.matchup ? (
                      <TierBadge confidence={confidence.matchup.matchup_confidence} size="sm" />
                    ) : (
                      <p className="text-[10px] leading-4 text-[#A09B8C]">
                        {confidence?.error ?? (teamsSelected
                          ? "Loading situational confidence…"
                          : "Situational confidence unavailable until two distinct GRID teams are selected.")}
                      </p>
                    )}
                    <p className="text-[11px] leading-[18px] text-[#C8AA6E]">
                      {teamNames[game.winner]} won. Series {after.team_a}–{after.team_b} after this game
                      {game.team_sides?.team_a ? ` · ${teamNames.team_a} on ${game.team_sides.team_a} side` : ""}.
                    </p>
                    <details className="group">
                      <summary className="cursor-pointer text-[10px] font-bold uppercase leading-4 tracking-[1px] text-[#A09B8C] hover:text-[#F0E6D2] focus-visible:outline-2 focus-visible:outline-[#C8AA6E]">
                        Draft and coach notes
                      </summary>
                      <div className="mt-2 space-y-2">
                        {(["team_a", "team_b"] as const).map((teamId) => (
                          <section className="space-y-1 rounded border-[0.8px] border-[#785A28]/60 p-2" key={teamId}>
                            <h4 className="text-[11px] font-bold text-[#F0E6D2]">{teamNames[teamId]}</h4>
                            <DraftActions championNames={championNames} game={game} kind="pick" teamId={teamId} />
                            <DraftActions championNames={championNames} game={game} kind="ban" teamId={teamId} />
                          </section>
                        ))}
                        {contextFallback ? (
                          <p className="text-[10px] leading-4 text-[#C89B3C]">
                            A context slice had fewer than 5 complete games; overall tendencies were used for that team.
                          </p>
                        ) : null}
                        <CoachNotes gameNumber={game.game_number} seriesId={seriesId ?? 0} teamNames={teamNames} />
                      </div>
                    </details>
                  </li>
                );
              })}
            </ol>
          </>
        ) : null}
      </div>
    </aside>
  );
}
