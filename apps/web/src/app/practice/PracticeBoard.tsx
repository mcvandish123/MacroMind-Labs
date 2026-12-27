"use client";

import Image from "next/image";
import { useMemo, useState } from "react";

import NavBar from "@/components/NavBar";
import { LaneIcon } from "@/features/champion-assets/ChampionArt";
import { api, type PracticeGame, type PracticeSeries } from "@/services/api";

import { MAP_IMAGE } from "../series-setup/map-projection";
import CritiquePanel from "./CritiquePanel";
import DraftPanel from "./DraftPanel";
import LoadError from "./LoadError";
import Panel from "./Panel";
import { buildCritiqueRequest, PRACTICE_ROLES, sideOf, withRivalRoles, type DraftContext } from "./practice-state";
import { seriesLabel } from "./practice-utils";
import { EMPTY_BOX, FIELD_LABEL, GOLD_LABEL, SELECT, TEAL_LABEL } from "./styles";
import TendenciesPanel from "./TendenciesPanel";
import { useDraft } from "./use-draft";
import { useLoad } from "./use-load";

// The strategy board, laning map and chat stay disabled until the changes that make them work.
const CARD_FILTERS = ["All cards", "Scenarios", "Lanes", "Items", "Analytics", "Docs"];
const STRATEGY_CARDS = ["Bot lane strategy", "Item strategy"];
const QUICK_PROMPTS = ["Show a safer bot lane option", "Plan around their jungle", "Explain this to my players"];
// Stable functions, so useLoad only runs again when its key changes.
const loadSeries = () => api.getPracticeSeries();
const loadCatalog = () => api.getChampions();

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

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_360px]">
          {/* A new match, team or game starts a new draft. */}
          <PracticeSession
            coachTeamId={coachTeamId}
            game={game}
            key={`${seriesId}:${coachTeamId}:${game?.game_id ?? ""}`}
            series={series}
          />
          <CoachPanel />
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
  series,
}: {
  coachTeamId: string;
  game: PracticeGame | null;
  series: PracticeSeries | null;
}) {
  const rivalTeamId = series
    ? series.team_a.team_id === coachTeamId
      ? series.team_b.team_id
      : series.team_a.team_id
    : null;
  // Later games need the earlier games' drafts, which the backend does not return yet.
  const playable = game?.game_number === 1;
  const catalog = useLoad(playable ? "champions" : null, loadCatalog);
  const coachPools = useLoad(playable ? coachTeamId : null, api.getTeamPools);
  const rivalPools = useLoad(playable ? rivalTeamId : null, api.getTeamPools);
  const tendencies = useLoad(rivalTeamId, api.getOpponentTendencies);

  const poolsLoading = coachPools.loading || rivalPools.loading;
  const context = useMemo<DraftContext | null>(() => {
    // Player pools only add suggestions and roles, so the draft can start without them.
    if (!game || !playable || !series || !rivalTeamId || !catalog.data?.champions.length || poolsLoading) return null;
    return {
      coachSide: sideOf(game, coachTeamId),
      coachTeamId,
      rivalTeamId,
      gameNumber: game.game_number,
      bestOf: series.best_of,
      coachPools: coachPools.data,
      rivalPools: rivalPools.data,
      catalog: catalog.data.champions,
    };
  }, [catalog.data, coachPools.data, coachTeamId, game, playable, poolsLoading, rivalPools.data, rivalTeamId, series]);

  const draft = useDraft(context);
  const moves = useMemo(() => (context ? withRivalRoles(draft.moves, context) : []), [context, draft.moves]);
  const critiqueRequest = game && rivalTeamId ? buildCritiqueRequest(moves, game, coachTeamId, rivalTeamId) : null;

  const notice = catalog.error ? (
    <LoadError message={catalog.error} onRetry={catalog.retry} />
  ) : (
    <p className="text-sm text-slate-400" role="status">
      {!game
        ? "Choose a match to start drafting."
        : !playable
          ? "The AI rival can only draft Game 1 for now. Later games need the drafts of the games before them."
          : catalog.loading || poolsLoading
            ? "Loading champions and player data…"
            : (catalog.data?.message ?? "The champion list is empty.")}
    </p>
  );

  return (
    <div className="min-w-0 space-y-6">
      <DraftPanel
        context={context}
        error={draft.error}
        moves={moves}
        notice={notice}
        onMovesChange={draft.setMoves}
        onRetry={draft.retry}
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

function CoachPanel() {
  return (
    <Panel className="flex flex-col" title="AI Coach">
      <p className={TEAL_LABEL}>Opponent-aware practice</p>
      <p className="mt-2 text-sm leading-6 text-slate-400">Answers will use evidence from the selected match.</p>
      <p className={`mt-5 ${EMPTY_BOX}`}>No messages yet</p>

      <div className="mt-8 lg:mt-auto lg:pt-8">
        <h3 className={GOLD_LABEL}>AI chatbox</h3>
        <ul className="mt-3 space-y-3">
          {QUICK_PROMPTS.map((prompt) => (
            <li key={prompt}>
              <button
                className="flex w-full items-center justify-between gap-3 border border-[#785A28] px-3 py-2.5 text-left text-sm text-slate-300 disabled:cursor-not-allowed"
                disabled
                type="button"
              >
                {prompt}
                <span aria-hidden="true" className="text-[#c8aa6e]">
                  +
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-3 border border-teal-400/70 bg-[#050b15] p-3">
          <label className="sr-only" htmlFor="coach-question">
            Ask about this match
          </label>
          <textarea
            className="block w-full resize-none bg-transparent text-sm text-slate-200 placeholder:text-slate-400 disabled:cursor-not-allowed"
            disabled
            id="coach-question"
            placeholder="Ask about this match…"
            rows={2}
          />
          <div className="mt-2 flex justify-end">
            <button
              className="rounded bg-teal-400 px-4 py-1.5 text-sm font-bold text-[#04202a] disabled:cursor-not-allowed disabled:opacity-50"
              disabled
              type="button"
            >
              Send
            </button>
          </div>
        </div>
      </div>
    </Panel>
  );
}
