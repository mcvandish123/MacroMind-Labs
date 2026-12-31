"use client";

import Image from "next/image";
import { useMemo, useState } from "react";

import NavBar from "@/components/NavBar";
import { LaneIcon } from "@/features/champion-assets/ChampionArt";
import { api, type PracticeGame, type PracticeSeries } from "@/services/api";

import { MAP_IMAGE } from "../series-setup/map-projection";
import CoachPanel from "./CoachPanel";
import CritiquePanel from "./CritiquePanel";
import DraftPanel from "./DraftPanel";
import LoadError from "./LoadError";
import Panel from "./Panel";
import { buildCritiqueRequest, createContext, PRACTICE_ROLES } from "./practice-state";
import { seriesLabel } from "./practice-utils";
import { FIELD_LABEL, SELECT } from "./styles";
import TendenciesPanel from "./TendenciesPanel";
import { useDraft } from "./use-draft";
import { useLoad, type Loaded } from "./use-load";

// The strategy board and laning map stay placeholders until the changes that make them work.
const CARD_FILTERS = ["All cards", "Scenarios", "Lanes", "Items", "Analytics", "Docs"];
const STRATEGY_CARDS = ["Bot lane strategy", "Item strategy"];
// Stable functions, so useLoad only runs again when its key changes.
const loadSeries = () => api.getPracticeSeries();
const loadCatalog = () => api.getChampions();
/** Null when the team has no recorded games. The backend answers 404 then, and trying again would not help. */
const loadPools = (teamId: string) =>
  api.getTeamPools(teamId).catch((error: unknown) => {
    if (error instanceof Error && error.message.startsWith("API 404:")) return null;
    throw error;
  });

export default function PracticeBoard() {
  const [seriesId, setSeriesId] = useState("");
  const [gameId, setGameId] = useState("");
  const [coachTeamId, setCoachTeamId] = useState("");

  const seriesList = useLoad("series", loadSeries);
  const games = useLoad(seriesId || null, api.getPracticeGames);
  const series = seriesList.data?.find((item) => item.series_id === seriesId) ?? null;
  // Start with the first game once the list has loaded.
  const game = games.data?.find((item) => item.game_id === gameId) ?? games.data?.[0] ?? null;

  function chooseSeries(id: string) {
    setSeriesId(id);
    setGameId("");
    setCoachTeamId(seriesList.data?.find((item) => item.series_id === id)?.team_a.team_id ?? "");
  }

  return (
    <main
      className="min-h-screen bg-[#050d19] text-slate-200"
      style={{
        backgroundImage:
          "radial-gradient(circle at 60% 0%, rgba(74,166,229,0.2), transparent 38%), linear-gradient(160deg, #071525 0%, #050d19 62%, #091428 100%)",
      }}
    >
      <NavBar current="practice" />

      <div className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:py-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold uppercase tracking-wide text-amber-100 sm:text-3xl">
              AI Rival Coach
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
              Practice a draft against an AI opponent, then review it with evidence from past matches.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_260px_210px]">
          <div className="sm:col-span-2 lg:col-span-1">
            <label className={FIELD_LABEL} htmlFor="practice-match">
              Match to practice
            </label>
            <select
              className={SELECT}
              disabled={!seriesList.data?.length}
              id="practice-match"
              onChange={(event) => chooseSeries(event.target.value)}
              value={seriesId}
            >
              <option value="">
                {seriesList.loading ? "Loading matches…" : seriesList.data?.length === 0 ? "No matches found" : "No match selected"}
              </option>
              {seriesList.data?.map((item) => (
                <option key={item.series_id} value={item.series_id}>
                  {seriesLabel(item)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={FIELD_LABEL} htmlFor="practice-team">
              You coach
            </label>
            <select
              className={SELECT}
              disabled={!series}
              id="practice-team"
              onChange={(event) => setCoachTeamId(event.target.value)}
              value={coachTeamId}
            >
              {series ? (
                [series.team_a, series.team_b].map((team) => (
                  <option key={team.team_id} value={team.team_id}>
                    {team.name}
                  </option>
                ))
              ) : (
                <option value="">No team</option>
              )}
            </select>
          </div>
          <div>
            <label className={FIELD_LABEL} htmlFor="practice-game">
              Game
            </label>
            <select
              className={SELECT}
              disabled={!games.data}
              id="practice-game"
              onChange={(event) => setGameId(event.target.value)}
              value={game?.game_id ?? ""}
            >
              {game ? (
                games.data?.map((item) => (
                  <option key={item.game_id} value={item.game_id}>
                    Game {item.game_number}
                  </option>
                ))
              ) : (
                <option value="">{games.loading ? "Loading games…" : "No game"}</option>
              )}
            </select>
          </div>
        </div>
        {seriesList.error || games.error ? (
          <div className="mt-4">
            <LoadError
              message={seriesList.error ?? games.error ?? ""}
              onRetry={seriesList.error ? seriesList.retry : games.retry}
            />
          </div>
        ) : null}

        {/* A new match, team or game starts a new draft and chat session. */}
        <div className="mt-6">
          <PracticeSession
            coachTeamId={coachTeamId}
            game={game}
            games={games}
            key={`${seriesId}:${coachTeamId}:${game?.game_id ?? ""}`}
            series={series}
          />
        </div>
      </div>

      <footer className="border-t border-slate-800 px-4 py-4 text-center text-xs leading-5 text-slate-400 sm:px-6">
        <p className="mx-auto max-w-5xl">
          MacroMind isn&apos;t endorsed by Riot Games and doesn&apos;t reflect the views or opinions of Riot Games or anyone
          officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are
          trademarks or registered trademarks of Riot Games, Inc.
        </p>
      </footer>
    </main>
  );
}

/** One practice draft. The page gives it a new key when the match, team or game changes. */
function PracticeSession({
  coachTeamId,
  game,
  games,
  series,
}: {
  coachTeamId: string;
  game: PracticeGame | null;
  /** Every recorded game of the match, because earlier games lock champions. */
  games: Loaded<PracticeGame[]>;
  series: PracticeSeries | null;
}) {
  const coachesTeamA = series?.team_a.team_id === coachTeamId;
  const coachTeam = (coachesTeamA ? series?.team_a : series?.team_b) ?? null;
  const rivalTeam = (coachesTeamA ? series?.team_b : series?.team_a) ?? null;
  const catalog = useLoad(game ? "champions" : null, loadCatalog);
  // Player pools only add suggestions, so the draft starts without waiting for them.
  const coachPools = useLoad(game && coachTeam ? coachTeam.team_id : null, loadPools);
  const rivalPools = useLoad(game && rivalTeam ? rivalTeam.team_id : null, loadPools);
  const tendencies = useLoad(rivalTeam?.team_id ?? null, api.getOpponentTendencies);

  const context = useMemo(
    () =>
      series && games.data && game && catalog.data?.champions.length
        ? createContext(series, games.data, game, coachTeamId, catalog.data.champions)
        : null,
    [catalog.data, coachTeamId, game, games.data, series],
  );
  const draft = useDraft(context);
  const critiqueRequest = context ? buildCritiqueRequest(draft.moves, context) : null;

  const notice = catalog.error ? (
    <LoadError message={catalog.error} onRetry={catalog.retry} />
  ) : (
    <p className="text-sm text-slate-400" role="status">
      {games.loading
        ? "Loading the games of this match…"
        : !game
          ? "Choose a match to start drafting."
          : catalog.loading
            ? "Loading champions…"
            : (catalog.data?.message ?? "The champion list is empty.")}
    </p>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-6">
        <DraftPanel
          coach={{ name: coachTeam?.name ?? "", pools: coachPools }}
          context={context}
          draft={draft}
          notice={notice}
          rival={{ name: rivalTeam?.name ?? "", pools: rivalPools }}
        />
        <StrategyBoard />
        <div className="grid gap-6 md:grid-cols-2">
          <LaningPanel />
          <TendenciesPanel tendencies={tendencies} />
        </div>
        <Panel title="Why this plan works">
          <p className="text-sm leading-6 text-slate-400">
            The reasons behind the plan appear here, with the past games they come from.
          </p>
        </Panel>
        <CritiquePanel
          key={critiqueRequest ? JSON.stringify(critiqueRequest) : "unfinished"}
          request={critiqueRequest}
        />
      </div>
      <CoachPanel context={context} moves={draft.moves} opponentTeamId={rivalTeam?.team_id ?? null} />
    </div>
  );
}

function StrategyBoard() {
  return (
    <section aria-labelledby="strategy-board-title">
      <h2 className="font-display text-lg font-bold text-[#c8aa6e]" id="strategy-board-title">
        Your strategy board
      </h2>
      <div aria-label="Filter cards" className="mt-3 flex flex-wrap gap-2" role="group">
        {CARD_FILTERS.map((filter, index) => (
          <button
            aria-pressed={index === 0}
            className={`rounded-md border border-[#c8aa6e]/70 px-3 py-1.5 text-xs disabled:cursor-not-allowed ${
              index === 0 ? "bg-teal-950 text-white" : "text-slate-300"
            }`}
            disabled
            key={filter}
            type="button"
          >
            {filter}
          </button>
        ))}
      </div>
      <div className="mt-4 grid gap-4 rounded-md border border-[#c8aa6e]/70 p-4 sm:grid-cols-2">
        {STRATEGY_CARDS.map((title) => (
          <article className="min-h-44 rounded-md bg-[#f1e6d2] p-5 text-[#091428]" key={title}>
            <h3 className="font-display text-base font-bold">{title}</h3>
            <p className="mt-2 text-sm leading-6">No plan yet.</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function LaningPanel() {
  return (
    <Panel title="Suggested laning">
      <div className="bg-[#050b15] px-4">
        <Image
          alt="Summoner's Rift minimap"
          className="mx-auto h-auto w-full max-w-[280px]"
          height={512}
          src={MAP_IMAGE.src}
          width={512}
        />
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-300">
        {PRACTICE_ROLES.map((role) => (
          <li className="flex items-center gap-1.5" key={role}>
            <LaneIcon role={role} />
            {role}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm leading-6 text-slate-400">Each role&apos;s position appears on the map.</p>
    </Panel>
  );
}

// Chat shares this session's selection key, so changing games resets it with the draft.

