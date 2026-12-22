"use client";


import NavBar from "@/components/NavBar";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import GameSummaryPanel from "./GameSummaryPanel";
import ConfidenceBadge from "./ConfidenceBadge";
import { api } from "@/services/api";
import type {
  ChampionCatalogItem,
  ChampionObservation,
  RecentChampionChange,
  ScoutingConfidenceTier,
  ScoutingReportRequestFilters,
  ScoutingReportResponse,
  ScoutingSide,
  ScoutingTeamOption,
  ScoutingTeamsResponse,
  PlannerDraft,
  Series,
} from "@/services/api";
import { matchGridTeam } from "@/app/series-planner/planner-state";

const EMPTY_TEAMS: ScoutingTeamOption[] = [];
const SCORE_PATTERN = /^\d{1,3}-\d{1,3}$/;
const GAME_NUMBER_PATTERN = /^[1-9]\d*$/;

function displayTeamName(team: ScoutingTeamOption): string {
  return team.name ? `${team.name} · ${team.team_id}` : team.team_id;
}

function confidenceLabel(tier: ScoutingConfidenceTier): string {
  switch (tier) {
    case "high":
      return "High sample";
    case "medium":
      return "Medium sample";
    case "low":
      return "Low sample";
    default:
      return "Insufficient data";
  }
}


function ObservationList({
  title,
  observations,
}: {
  title: string;
  observations: ChampionObservation[];
}) {
  const topObservations = observations.slice(0, 5);

  return (
    <section aria-label={title} className="rounded-lg border border-[#785A28]/50 bg-[#06101f] p-4">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-[#e7d5aa]">{title}</h3>
        <span className="text-[10px] uppercase tracking-wider text-slate-500">Top 5 · complete drafts</span>
      </header>
      {topObservations.length === 0 ? (
        <p className="rounded-md border border-slate-800 bg-[#081426] px-3 py-4 text-xs text-slate-400">
          No {title.toLowerCase()} with complete draft coverage in this sample.
        </p>
      ) : (
        <ol className="space-y-3">
          {topObservations.map((observation) => (
            <li className="space-y-1.5" key={observation.champion_id}>
              <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="min-w-0 truncate font-medium text-slate-100">
                  {observation.champion_name ?? observation.champion_id}
                </span>
                <span className="shrink-0 tabular-nums text-[#e6c982]">
                  {observation.count}/{observation.denominator} · {Math.round(observation.rate * 100)}%
                </span>
              </div>
              <div
                aria-hidden="true"
                className="h-1.5 overflow-hidden rounded-full bg-slate-800"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#4aa6e5] to-[#c8aa6e]"
                  style={{ width: `${Math.min(100, Math.max(0, observation.rate * 100))}%` }}
                />
              </div>
              <p className="text-[10px] text-slate-500">
                {confidenceLabel(observation.confidence)} · sample n={observation.sample_size}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function RecentChangeRow({ change }: { change: RecentChampionChange }) {
  const difference = Math.round(change.rate_delta * 100);
  const verb = difference > 0 ? "more often" : "less often";

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-800/80 py-2 last:border-0">
      <span className="text-xs text-slate-200">
        <span className="mr-2 rounded border border-slate-700 px-1.5 py-0.5 text-[9px] uppercase text-slate-400">
          {change.kind}
        </span>
        {change.champion_name ?? change.champion_id}
      </span>
      <span className={`text-xs font-semibold tabular-nums ${difference > 0 ? "text-teal-200" : "text-amber-200"}`}>
        {Math.abs(difference)} pp {verb}
      </span>
    </li>
  );
}

function RecentChangesPanel({ report }: { report: ScoutingReportResponse }) {
  const changes = report.recent_changes;
  const periodText = `${changes.recent_games} recent / ${changes.previous_games} previous games`;

  return (
    <section className="rounded-lg border border-[#785A28]/45 bg-[#091428] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-[#e7d5aa]">Recent changes</h3>
        <span className="text-[10px] text-slate-500">{periodText}</span>
      </div>
      {changes.status === "available" ? (
        <>
          <p className="mt-2 text-[10px] text-slate-500">
            Latest dated period vs the preceding period · {changes.recent_start?.slice(0, 10) ?? "—"} to {changes.recent_end?.slice(0, 10) ?? "—"}
          </p>
          {changes.items.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400">No pick or ban rate differences in these periods.</p>
          ) : (
            <ul className="mt-2">
              {changes.items.slice(0, 6).map((change) => (
                <RecentChangeRow change={change} key={`${change.kind}-${change.champion_id}`} />
              ))}
            </ul>
          )}
        </>
      ) : (
        <p aria-live="polite" className="mt-3 text-xs leading-5 text-slate-400">
          {changes.message ?? "Recent comparisons are unavailable."} Both periods need at least five dated games before changes are shown.
        </p>
      )}
    </section>
  );
}

function ScoutingPanel({
  team,
  report,
  loading,
  error,
}: {
  team: ScoutingTeamOption | undefined;
  report: ScoutingReportResponse | null;
  loading: boolean;
  error: string | null;
}) {
  const label = team?.name ?? team?.team_id ?? "Selected team";

  return (
    <article className="min-w-0 rounded-lg border border-[#785A28]/70 bg-[#091428]/95 p-4 shadow-xl shadow-black/20 sm:p-5">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-[#785A28]/30 pb-3">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-[0.28em] text-[#8edfd6]">Team scouting</p>
          <h2 className="mt-1 truncate text-xl font-bold text-[#f4e9cf]">{label}</h2>
          <p className="mt-1 break-all text-[10px] text-slate-500">GRID team ID · {team?.team_id ?? "not selected"}</p>
        </div>
        {report ? (
          <div className="flex flex-wrap gap-2">
            <ConfidenceBadge tier={report.pick_confidence.tier} sampleSize={report.pick_confidence.sample_size} />
            <ConfidenceBadge tier={report.ban_confidence.tier} sampleSize={report.ban_confidence.sample_size} />
          </div>
        ) : null}
      </header>

      {loading ? (
        <p aria-live="polite" className="rounded-md border border-slate-800 bg-[#06101f] p-5 text-sm text-slate-300" role="status">
          Loading historical scouting data…
        </p>
      ) : error ? (
        <p className="rounded-md border border-rose-400/40 bg-rose-950/30 p-4 text-sm text-rose-100" role="alert">
          {error}
        </p>
      ) : !report ? (
        <p className="rounded-md border border-slate-800 bg-[#06101f] p-5 text-sm text-slate-400">
          Choose two different GRID teams to compare historical drafts.
        </p>
      ) : report.status === "unavailable" ? (
        <div className="space-y-3 rounded-md border border-amber-300/40 bg-amber-950/20 p-4">
          <p className="text-sm font-semibold text-amber-100">Historical data unavailable</p>
          <p className="text-xs leading-5 text-slate-300">{report.warnings[0] ?? "No valid GRID sessions were found for this team."}</p>
        </div>
      ) : report.status === "empty" ? (
        <p className="rounded-md border border-slate-800 bg-[#06101f] p-5 text-sm text-slate-300" role="status">
          No completed historical games are available for this team and filter set.
        </p>
      ) : (
        <>
          {report.status === "partial" ? (
            <p className="mb-4 rounded-md border border-amber-300/40 bg-amber-950/20 px-3 py-2 text-xs leading-5 text-amber-100" role="status">
              Partial GRID coverage: available observations are shown, but some series, drafts, or filter fields may be incomplete.
            </p>
          ) : null}
          <div className="mb-4 grid grid-cols-2 gap-2 text-center">
            <div className="rounded-md border border-slate-800 bg-[#06101f] p-3">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">Matched games</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-white">{report.samples.filter_matched_team_games}</p>
            </div>
            <div className="rounded-md border border-slate-800 bg-[#06101f] p-3">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">Complete drafts</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-white">{report.coverage.complete_draft_games}</p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <ObservationList observations={report.picks} title="Most picked" />
            <ObservationList observations={report.bans} title="Most banned" />
          </div>

          <div className="mt-3 grid gap-3 xl:grid-cols-2">
            <section className="rounded-lg border border-slate-800 bg-[#06101f] p-4">
              <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-[#e7d5aa]">Fearless fallbacks</h3>
              <p className="mt-3 text-xs leading-5 text-slate-400">
                Unsupported by the inspected GRID fields. {report.fearless_fallback.message} No fallback behavior or recommendation is inferred.
              </p>
            </section>
            <RecentChangesPanel report={report} />
          </div>

          <details className="mt-3 rounded-lg border border-slate-800 bg-[#06101f] p-3">
            <summary className="cursor-pointer text-xs font-semibold text-slate-300 focus-visible:outline-2 focus-visible:outline-[#c8aa6e]">
              Coverage and methodology
            </summary>
            <div className="mt-3 space-y-2 text-[11px] leading-5 text-slate-400">
              <p>
                Pick denominator: {report.samples.pick_denominator}; ban denominator: {report.samples.ban_denominator}. Counts are distinct team-games, and rates use only complete draft coverage.
              </p>
              <p>
                Coverage: {report.coverage.partial_draft_games} partial drafts, {report.coverage.missing_draft_games} missing drafts, {report.coverage.games_without_dates} games without dates, {report.coverage.games_without_side} games without side, and {report.coverage.games_without_pre_game_score} without a pre-game score.
              </p>
              {report.unsupported_fields.length > 0 ? (
                <p>Unsupported fields: {report.unsupported_fields.join(", ")}.</p>
              ) : null}
              <ul className="list-disc space-y-1 pl-4">
                {report.methodology.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </div>
          </details>
        </>
      )}
    </article>
  );
}

function directoryMessage(response: ScoutingTeamsResponse): string {
  if (response.status === "partial") {
    return response.message ?? "Some GRID series are incomplete; available teams can still be selected.";
  }
  if (response.status === "empty") {
    return response.message ?? "No team identifiers were found in valid GRID games.";
  }
  return response.message ?? "GRID team selection is unavailable.";
}

type SeriesContextResult = {
  seriesId: number;
  series: Series | null;
  draft: PlannerDraft | null;
  error: string | null;
};

export default function ScoutReport({
  initialSeriesId,
  invalidSeriesId,
}: {
  initialSeriesId: number | null;
  invalidSeriesId: boolean;
}) {
  const [teamsResponse, setTeamsResponse] = useState<ScoutingTeamsResponse | null>(null);
  const [championCatalog, setChampionCatalog] = useState<ChampionCatalogItem[]>([]);
  const [teamsLoading, setTeamsLoading] = useState(true);
  const [teamsError, setTeamsError] = useState<string | null>(null);
  const [primaryTeamId, setPrimaryTeamId] = useState("");
  const [opponentTeamId, setOpponentTeamId] = useState("");
  const [side, setSide] = useState<ScoutingSide | "">("");
  const [gameNumber, setGameNumber] = useState("");
  const [scoreBefore, setScoreBefore] = useState("");
  const [seriesContextResult, setSeriesContextResult] = useState<SeriesContextResult | null>(null);
  const [reportData, setReportData] = useState<{
    key: string;
    reports: { primary: ScoutingReportResponse; opponent: ScoutingReportResponse };
  } | null>(null);
  const [reportRequestError, setReportRequestError] = useState<{ key: string; message: string } | null>(null);

  const teams = teamsResponse?.teams ?? EMPTY_TEAMS;
  const seriesContext = seriesContextResult?.seriesId === initialSeriesId ? seriesContextResult : null;
  const series = seriesContext?.series ?? null;
  const plannerDraft = seriesContext?.draft ?? null;
  const seriesContextLoading = initialSeriesId !== null && seriesContext === null;
  const primaryTeam = teams.find((team) => team.team_id === primaryTeamId);
  const opponentTeam = teams.find((team) => team.team_id === opponentTeamId);

  useEffect(() => {
    let active = true;
    const loadDirectoryAndSeries = async () => {
      const [directoryResult, seriesResult, championsResult] = await Promise.allSettled([
        api.getScoutingTeams(),
        initialSeriesId === null ? Promise.resolve(null) : api.getSeries(initialSeriesId),
        api.getChampions(),
      ]);
      if (!active) return;

      const directory = directoryResult.status === "fulfilled" ? directoryResult.value : null;
      setChampionCatalog(championsResult.status === "fulfilled" ? championsResult.value.champions : []);
      if (directory) {
        setTeamsResponse(directory);
      } else {
        setTeamsError(
          directoryResult.status === "rejected" && directoryResult.reason instanceof Error
            ? directoryResult.reason.message
            : "Unable to load GRID team choices.",
        );
      }
      setTeamsLoading(false);

      const setDefaultTeams = () => {
        const options = directory?.teams ?? [];
        const cloud9 = options.find((team) => /cloud\s*9/i.test(team.name ?? ""));
        const firstChoice = cloud9 ?? options[0];
        const secondChoice = options.find((team) => team.team_id !== firstChoice?.team_id);
        setPrimaryTeamId(firstChoice?.team_id ?? "");
        setOpponentTeamId(secondChoice?.team_id ?? "");
      };

      if (initialSeriesId === null) {
        setDefaultTeams();
        return;
      }
      if (seriesResult.status === "rejected" || !seriesResult.value) {
        const error = seriesResult.status === "rejected" && seriesResult.reason instanceof Error
          ? seriesResult.reason.message
          : "The requested series could not be found.";
        setSeriesContextResult({ seriesId: initialSeriesId, series: null, draft: null, error });
        setDefaultTeams();
        return;
      }

      const loadedSeries = seriesResult.value;
      let savedDraft: PlannerDraft | null = null;
      let draftError: string | null = null;
      try {
        savedDraft = await api.getPlannerDraft(initialSeriesId);
      } catch (error) {
        draftError = error instanceof Error ? error.message : "Saved draft storage is unavailable.";
      }
      if (!active) return;

      const teamAId = loadedSeries.team_a_grid_id ?? (
        directory ? matchGridTeam(loadedSeries.blue_team, directory.teams)?.team_id : undefined
      ) ?? "";
      const teamBId = loadedSeries.team_b_grid_id ?? (
        directory ? matchGridTeam(loadedSeries.red_team, directory.teams)?.team_id : undefined
      ) ?? "";
      setPrimaryTeamId(teamAId);
      setOpponentTeamId(teamBId);
      if (savedDraft) {
        const score = savedDraft.main.completed_games.reduce(
          (current, game) => ({ ...current, [game.winner]: current[game.winner] + 1 }),
          { team_a: 0, team_b: 0 },
        );
        setGameNumber(String(savedDraft.main.draft.game_number));
        setScoreBefore(`${score.team_a}-${score.team_b}`);
        setSide(savedDraft.main.draft.team_sides?.team_a ?? "");
      }
      setSeriesContextResult({
        seriesId: initialSeriesId,
        series: loadedSeries,
        draft: savedDraft,
        error: draftError,
      });
    };
    void loadDirectoryAndSeries();
    return () => { active = false; };
  }, [initialSeriesId]);

  const refreshPlannerDraft = useCallback(async () => {
    if (initialSeriesId === null) return;
    const latestDraft = await api.getPlannerDraft(initialSeriesId);
    setSeriesContextResult((current) =>
      current?.seriesId === initialSeriesId ? { ...current, draft: latestDraft, error: null } : current,
    );
    if (latestDraft) {
      const score = latestDraft.main.completed_games.reduce(
        (current, game) => ({ ...current, [game.winner]: current[game.winner] + 1 }),
        { team_a: 0, team_b: 0 },
      );
      setGameNumber(String(latestDraft.main.draft.game_number));
      setScoreBefore(`${score.team_a}-${score.team_b}`);
      setSide(latestDraft.main.draft.team_sides?.team_a ?? "");
    }
  }, [initialSeriesId]);

  const filterError = useMemo(() => {
    if (gameNumber && (!GAME_NUMBER_PATTERN.test(gameNumber) || !Number.isSafeInteger(Number(gameNumber)))) {
      return "Game number must be a positive whole number.";
    }
    const normalizedScore = scoreBefore.trim();
    if (normalizedScore && !SCORE_PATTERN.test(normalizedScore)) {
      return "Series score must use the format wins-losses, such as 1-0.";
    }
    return null;
  }, [gameNumber, scoreBefore]);

  const reportRequest = useMemo(() => {
    if (
      teamsLoading ||
      !primaryTeamId ||
      !opponentTeamId ||
      primaryTeamId === opponentTeamId ||
      filterError
    ) {
      return null;
    }
    const filters: ScoutingReportRequestFilters = {
      ...(side ? { side } : {}),
      ...(gameNumber ? { game_number: Number(gameNumber) } : {}),
      ...(scoreBefore.trim() ? { score_before: scoreBefore.trim() } : {}),
    };
    return {
      key: JSON.stringify([primaryTeamId, opponentTeamId, side, gameNumber, scoreBefore.trim()]),
      primaryTeamId,
      opponentTeamId,
      filters,
    };
  }, [filterError, gameNumber, opponentTeamId, primaryTeamId, scoreBefore, side, teamsLoading]);

  const reports = reportRequest && reportData?.key === reportRequest.key
    ? reportData.reports
    : { primary: null, opponent: null };
  const reportsLoading = Boolean(
    reportRequest &&
    reportData?.key !== reportRequest.key &&
    reportRequestError?.key !== reportRequest.key,
  );
  const selectionError = primaryTeamId && opponentTeamId && primaryTeamId === opponentTeamId
    ? "Choose two different GRID teams to compare."
    : null;
  const reportsError = filterError ?? selectionError ?? (
    reportRequest && reportRequestError?.key === reportRequest.key
      ? reportRequestError.message
      : null
  );

  useEffect(() => {
    if (!reportRequest) return;

    let active = true;
    Promise.all([
      api.getScoutingReport(reportRequest.primaryTeamId, reportRequest.filters),
      api.getScoutingReport(reportRequest.opponentTeamId, reportRequest.filters),
    ])
      .then(([primary, opponent]) => {
        if (!active) return;
        setReportData({ key: reportRequest.key, reports: { primary, opponent } });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setReportRequestError({
          key: reportRequest.key,
          message: error instanceof Error ? error.message : "Unable to load scouting reports.",
        });
      });
    return () => { active = false; };
  }, [reportRequest]);

  const opponentChoices = teams.filter((team) => team.team_id !== primaryTeamId);

  return (
    <main
      className="relative min-h-screen overflow-hidden bg-[#050d19] text-slate-100"
      style={{
        backgroundImage: "radial-gradient(circle at 14% 0%, rgba(74,166,229,0.22), transparent 34%), linear-gradient(160deg, #071525 0%, #050d19 62%, #091428 100%)",
      }}
    >
      <div aria-hidden="true" className="pointer-events-none absolute -left-24 top-32 h-72 w-72 rounded-full bg-[#4aa6e5]/10 blur-[100px]" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-20 top-[38rem] h-80 w-80 rounded-full bg-[#c8aa6e]/10 blur-[110px]" />
      <div className="relative">
        <NavBar
          current="scouting"
          hrefs={initialSeriesId !== null ? { "series-planner": `/series-planner?seriesId=${initialSeriesId}` } : undefined}
        />

        <div className="mx-auto max-w-[1279px] space-y-6 px-4 py-7 sm:px-6 sm:py-9 lg:px-8">
          <section aria-labelledby="scout-title" className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[10px] uppercase tracking-[0.34em] text-[#8edfd6]">Historical draft intelligence</p>
              <h1 className="mt-2 font-display text-3xl font-bold uppercase tracking-wide text-amber-100 sm:text-4xl" id="scout-title">Scout Report</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
                Compare observed pick and ban patterns from valid GRID game records. Rates describe historical samples, not recommendations or probabilities.
              </p>
            </div>
            <span className="rounded border border-[#785A28]/60 bg-[#091428]/75 px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-[#e7d5aa]">
              GRID historical data
            </span>
          </section>

          {series ? (
            <section aria-label="Current series" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-teal-300/40 bg-teal-950/20 px-4 py-3">
              <p className="text-sm font-semibold text-teal-100">
                Series {series.id} · {series.blue_team} vs {series.red_team}
              </p>
              <Link
                className="rounded border border-teal-300/40 px-3 py-1.5 text-xs font-semibold text-teal-100 hover:bg-teal-950/40 focus-visible:outline-2 focus-visible:outline-teal-300"
                href={`/series-planner?seriesId=${series.id}`}
              >
                Back to Series Planner
              </Link>
            </section>
          ) : null}
          {seriesContextLoading ? (
            <p className="rounded border border-slate-800 bg-[#091428]/80 px-4 py-3 text-xs text-slate-300" role="status">
              Loading series {initialSeriesId} and its saved draft…
            </p>
          ) : null}
          {invalidSeriesId ? (
            <p className="rounded border border-amber-300/40 bg-amber-950/20 px-4 py-3 text-xs leading-5 text-amber-100" role="alert">
              The seriesId parameter is invalid. Choose teams manually to continue.
            </p>
          ) : null}
          {seriesContext?.error ? (
            <p className="rounded border border-amber-300/40 bg-amber-950/20 px-4 py-3 text-xs leading-5 text-amber-100" role="alert">
              {seriesContext.series
                ? `The series loaded, but its saved draft could not be read: ${seriesContext.error}`
                : `Series ${initialSeriesId} could not be loaded. Choose teams manually to continue: ${seriesContext.error}`}
            </p>
          ) : null}

          <section aria-label="Report controls" className="rounded-lg border border-[#785A28]/60 bg-[#091428]/90 p-4 shadow-lg shadow-black/20 sm:p-5">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Cloud9 / reference team</span>
                <select
                  className="w-full rounded-md border border-slate-700 bg-[#050d19] px-3 py-2.5 text-sm text-white outline-none focus:border-[#c8aa6e] focus:ring-2 focus:ring-[#c8aa6e]/30 disabled:opacity-50"
                  disabled={teamsLoading || teams.length === 0}
                  onChange={(event) => {
                    const nextId = event.target.value;
                    setPrimaryTeamId(nextId);
                    if (nextId === opponentTeamId) {
                      setOpponentTeamId(teams.find((team) => team.team_id !== nextId)?.team_id ?? "");
                    }
                  }}
                  value={primaryTeamId}
                >
                  {teams.map((team) => <option key={team.team_id} value={team.team_id}>{displayTeamName(team)}</option>)}
                </select>
              </label>
              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Opponent</span>
                <select
                  className="w-full rounded-md border border-slate-700 bg-[#050d19] px-3 py-2.5 text-sm text-white outline-none focus:border-[#c8aa6e] focus:ring-2 focus:ring-[#c8aa6e]/30 disabled:opacity-50"
                  disabled={teamsLoading || opponentChoices.length === 0}
                  onChange={(event) => setOpponentTeamId(event.target.value)}
                  value={opponentTeamId}
                >
                  {opponentChoices.map((team) => <option key={team.team_id} value={team.team_id}>{displayTeamName(team)}</option>)}
                </select>
              </label>
              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Side</span>
                <select
                  className="w-full rounded-md border border-slate-700 bg-[#050d19] px-3 py-2.5 text-sm text-white outline-none focus:border-[#c8aa6e] focus:ring-2 focus:ring-[#c8aa6e]/30"
                  onChange={(event) => setSide(event.target.value as ScoutingSide | "")}
                  value={side}
                >
                  <option value="">All sides</option>
                  <option value="blue">Blue side</option>
                  <option value="red">Red side</option>
                </select>
              </label>
              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Game number</span>
                <input
                  aria-describedby="filter-hint"
                  className="w-full rounded-md border border-slate-700 bg-[#050d19] px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-[#c8aa6e] focus:ring-2 focus:ring-[#c8aa6e]/30"
                  inputMode="numeric"
                  min="1"
                  onChange={(event) => setGameNumber(event.target.value)}
                  placeholder="Any game"
                  type="number"
                  value={gameNumber}
                />
              </label>
              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Score before game</span>
                <input
                  aria-describedby="filter-hint"
                  aria-invalid={Boolean(scoreBefore.trim() && !SCORE_PATTERN.test(scoreBefore.trim()))}
                  className="w-full rounded-md border border-slate-700 bg-[#050d19] px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-[#c8aa6e] focus:ring-2 focus:ring-[#c8aa6e]/30"
                  inputMode="numeric"
                  onChange={(event) => setScoreBefore(event.target.value)}
                  placeholder="Any score · e.g. 1-0"
                  type="text"
                  value={scoreBefore}
                />
              </label>
            </div>
            <p className="mt-3 text-[11px] leading-5 text-slate-500" id="filter-hint">
              Filters apply to both reports. Score is each team’s own wins-losses before that game; unknown results are not guessed.
            </p>
            {filterError ? <p className="mt-2 text-xs text-rose-200" role="alert">{filterError}</p> : null}
            {teamsLoading ? <p className="mt-3 text-xs text-slate-300" role="status">Loading GRID team choices…</p> : null}
            {teamsError ? <p className="mt-3 text-xs text-rose-200" role="alert">{teamsError}</p> : null}
            {!teamsLoading && teamsResponse && teamsResponse.status !== "available" ? (
              <p className="mt-3 text-xs leading-5 text-amber-100" role="status">{directoryMessage(teamsResponse)}</p>
            ) : null}
            {!teamsLoading && !teamsError && teams.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">No historical team choices are available. Confirm that GRID data is configured on the backend.</p>
            ) : null}
          </section>

          <section aria-label="Scouting reports and official game summaries" className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
            <div aria-label="Side-by-side historical reports" className="grid items-start gap-5 lg:grid-cols-2">
              <ScoutingPanel error={reportsError} loading={reportsLoading} report={reports.primary} team={primaryTeam} />
              <ScoutingPanel error={reportsError} loading={reportsLoading} report={reports.opponent} team={opponentTeam} />
            </div>
            <GameSummaryPanel
              championCatalog={championCatalog}
              completedGames={plannerDraft?.main.completed_games ?? []}
              gridTeamIds={{
                team_a: series?.team_a_grid_id ?? (primaryTeamId || null),
                team_b: series?.team_b_grid_id ?? (opponentTeamId || null),
              }}
              loading={seriesContextLoading}
              onRefresh={refreshPlannerDraft}
              seriesId={series?.id ?? null}
              teamNames={{
                team_a: series?.blue_team ?? (primaryTeam?.name || primaryTeamId || "Team A"),
                team_b: series?.red_team ?? (opponentTeam?.name || opponentTeamId || "Team B"),
              }}
            />
          </section>

          <p className="pb-4 text-center text-[10px] leading-5 text-slate-600">
            Confidence labels describe sample sizes only. Historical observations do not imply Fearless Draft rules or recommend future picks.
          </p>
        </div>
      </div>
    </main>
  );
}
