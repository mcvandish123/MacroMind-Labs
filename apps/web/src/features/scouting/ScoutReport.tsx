"use client";

import NavBar, { type NavLinkItem } from "@/components/NavBar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import GameSummaryPanel from "./GameSummaryPanel";
import { api } from "@/services/api";
import type {
  ChampionCatalogItem,
  ScoutingReportRequestFilters,
  ScoutingReportResponse,
  ScoutingSide,
  ScoutingSituations,
  ScoutingTeamOption,
  ScoutingTeamsResponse,
  PlannerDraft,
  Series,
} from "@/services/api";
import { matchGridTeam } from "@/app/series-planner/planner-state";
import FearlessFallbacks from "./components/FearlessFallbacks";
import PrepDayTabs from "./components/PrepDayTabs";
import RecentChangesSection from "./components/RecentChangesSection";
import ReportControls, { type FocusTeam } from "./components/ReportControls";
import ReportSettings from "./components/ReportSettings";
import SituationBreakdown from "./components/SituationBreakdown";
import TeamComparisonCard, { CoverageNotes } from "./components/TeamComparisonCard";
import { lato } from "./fonts";
import type { DraftKind } from "./report-view-model";

const EMPTY_TEAMS: ScoutingTeamOption[] = [];
const SCORE_PATTERN = /^\d{1,3}-\d{1,3}$/;
const GAME_NUMBER_PATTERN = /^[1-9]\d*$/;
const SUMMARIES_PANEL_ID = "scout-game-summaries";

/** The four Figma "Upper blue glow" ellipses (1765×842, 22% #4AA6E5) at their frame offsets. */
const PAGE_GLOWS = [372, 824, 1494, 2114]
  .map((y) => `radial-gradient(882px 421px at 50% ${y}px, rgba(74, 166, 229, 0.22), rgba(74, 166, 229, 0))`)
  .join(", ");

const FIELD_CLASS =
  "w-full rounded-md border border-[#785A28] bg-[#010A13] px-3 py-2.5 text-sm text-[#F0E6D2] outline-none placeholder:text-[#5B5A56] focus:border-[#C8AA6E] focus:ring-2 focus:ring-[#C8AA6E]/30 disabled:opacity-50";

function displayTeamName(team: ScoutingTeamOption): string {
  return team.name ? `${team.name} · ${team.team_id}` : team.team_id;
}

function prepDayLinks(seriesId: number | null): NavLinkItem[] {
  const query = seriesId !== null ? `?seriesId=${seriesId}` : "";
  return [
    { page: "home", label: "Home", href: "/" },
    { page: "prep-day", label: "Prep Day", href: `/series-setup${query}` },
    { page: "practice", label: "AI Rival Coach", href: "/practice" },
  ];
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

type SituationsEntry = { data: ScoutingSituations; error: null } | { data: null; error: string };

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
  const [focusTeam, setFocusTeam] = useState<FocusTeam>("opponent");
  const [situationKind, setSituationKind] = useState<DraftKind>("pick");
  const [situationsByTeam, setSituationsByTeam] = useState<Record<string, SituationsEntry>>({});
  const [settingsOpen, setSettingsOpen] = useState(initialSeriesId === null);
  const [summariesOpen, setSummariesOpen] = useState(false);
  const pendingSituations = useRef(new Set<string>());
  const summariesButtonRef = useRef<HTMLButtonElement>(null);
  const summariesPanelRef = useRef<HTMLElement>(null);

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
        setSettingsOpen(true);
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
      if (!teamAId || !teamBId) setSettingsOpen(true);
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

  // Situational breakdowns cover a team's whole GRID history, so they are cached per team and reused when toggling.
  const focusTeamId = focusTeam === "primary" ? primaryTeamId : opponentTeamId;
  const situationsReady = !teamsLoading && Boolean(focusTeamId) && primaryTeamId !== opponentTeamId;
  const situationsEntry = situationsReady ? situationsByTeam[focusTeamId] : undefined;
  const hasSituationsEntry = situationsEntry !== undefined;

  useEffect(() => {
    if (!situationsReady || hasSituationsEntry || pendingSituations.current.has(focusTeamId)) return;
    const pending = pendingSituations.current;
    pending.add(focusTeamId);
    api.getScoutingSituations(focusTeamId)
      .then((data) => {
        setSituationsByTeam((current) => ({ ...current, [focusTeamId]: { data, error: null } }));
      })
      .catch((error: unknown) => {
        setSituationsByTeam((current) => ({
          ...current,
          [focusTeamId]: {
            data: null,
            error: error instanceof Error ? error.message : "Unable to load situational breakdowns.",
          },
        }));
      })
      .finally(() => pending.delete(focusTeamId));
  }, [focusTeamId, hasSituationsEntry, situationsReady]);

  const closeSummaries = useCallback(() => {
    setSummariesOpen(false);
    summariesButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!summariesOpen) return;
    summariesPanelRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSummaries();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [closeSummaries, summariesOpen]);

  const opponentChoices = teams.filter((team) => team.team_id !== primaryTeamId);
  const primaryName = primaryTeam?.name ?? (primaryTeamId || "Team");
  const opponentName = opponentTeam?.name ?? (opponentTeamId || "Opponent");
  const focusName = focusTeam === "primary" ? primaryName : opponentName;
  const focusReport = focusTeam === "primary" ? reports.primary : reports.opponent;
  const linkedSeriesId = series?.id ?? initialSeriesId;
  const plannerHref = linkedSeriesId !== null ? `/series-planner?seriesId=${linkedSeriesId}` : "/series-planner";
  const navLinks = useMemo(() => prepDayLinks(linkedSeriesId), [linkedSeriesId]);
  const settingsSummary = [
    primaryTeamId && opponentTeamId ? `${primaryName} vs ${opponentName}` : "Choose teams",
    side ? `${side === "blue" ? "Blue" : "Red"} side` : "All sides",
    gameNumber ? `Game ${gameNumber}` : "Any game",
    scoreBefore.trim() ? `Score ${scoreBefore.trim()}` : "Any score",
  ].join(" · ");

  return (
    <main className={`${lato.className} relative min-h-screen overflow-x-clip bg-[#010A13] text-[#F0E6D2]`}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ backgroundImage: PAGE_GLOWS }} />
      <div className="relative">
        <NavBar current="prep-day" links={navLinks} />

        <div className="mx-auto w-full max-w-[1344px] px-4 pb-16 sm:px-6 lg:px-8">
          <section aria-labelledby="scout-title" className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-3 pt-8 sm:pt-9">
            <div className="min-w-0">
              <h1 className="font-display text-[28px] font-bold uppercase leading-[38px] tracking-[0.3px] text-[#F0E6D2] sm:text-[32px] sm:leading-[42px]" id="scout-title">
                Scout Report
              </h1>
              <p className="mt-1 max-w-2xl text-sm leading-[22px] text-[#A09B8C]">
                Observed pick and ban patterns from valid GRID game records. Rates describe historical samples, not recommendations or probabilities.
              </p>
              {series ? (
                <p className="mt-1 text-xs leading-[18px] text-[#C8AA6E]">
                  Series {series.id} · {series.blue_team} vs {series.red_team}
                </p>
              ) : null}
            </div>
            <PrepDayTabs seriesId={linkedSeriesId} />
          </section>

          {seriesContextLoading ? (
            <p className="mb-3 rounded-lg border-[0.8px] border-[#785A28] bg-[#091428]/80 px-4 py-3 text-xs text-[#A09B8C]" role="status">
              Loading series {initialSeriesId} and its saved draft…
            </p>
          ) : null}
          {invalidSeriesId ? (
            <p className="mb-3 rounded-lg border-[0.8px] border-[#C89B3C] bg-[#091428]/80 px-4 py-3 text-xs leading-5 text-[#F0E6D2]" role="alert">
              The seriesId parameter is invalid. Choose teams manually in Report settings to continue.
            </p>
          ) : null}
          {seriesContext?.error ? (
            <p className="mb-3 rounded-lg border-[0.8px] border-[#C89B3C] bg-[#091428]/80 px-4 py-3 text-xs leading-5 text-[#F0E6D2]" role="alert">
              {seriesContext.series
                ? `The series loaded, but its saved draft could not be read: ${seriesContext.error}`
                : `Series ${initialSeriesId} could not be loaded. Choose teams manually to continue: ${seriesContext.error}`}
            </p>
          ) : null}

          <ReportControls
            focusTeam={focusTeam}
            onFocusTeamChange={setFocusTeam}
            onToggleSummaries={() => (summariesOpen ? closeSummaries() : setSummariesOpen(true))}
            plannerHref={plannerHref}
            primaryLabel={primaryTeam?.name ?? "Team"}
            showingLabel={`Showing ${focusName}`}
            summariesButtonRef={summariesButtonRef}
            summariesOpen={summariesOpen}
            summariesPanelId={SUMMARIES_PANEL_ID}
            teamsReady={!teamsLoading && teams.length > 0}
          />

          <ReportSettings onToggle={() => setSettingsOpen((open) => !open)} open={settingsOpen} summary={settingsSummary}>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
              <label className="space-y-1.5 text-xs font-bold text-[#A09B8C]">
                <span>Cloud9 / reference team</span>
                <select
                  className={FIELD_CLASS}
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
              <label className="space-y-1.5 text-xs font-bold text-[#A09B8C]">
                <span>Opponent</span>
                <select
                  className={FIELD_CLASS}
                  disabled={teamsLoading || opponentChoices.length === 0}
                  onChange={(event) => setOpponentTeamId(event.target.value)}
                  value={opponentTeamId}
                >
                  {opponentChoices.map((team) => <option key={team.team_id} value={team.team_id}>{displayTeamName(team)}</option>)}
                </select>
              </label>
              <label className="space-y-1.5 text-xs font-bold text-[#A09B8C]">
                <span>Side</span>
                <select
                  className={FIELD_CLASS}
                  onChange={(event) => setSide(event.target.value as ScoutingSide | "")}
                  value={side}
                >
                  <option value="">All sides</option>
                  <option value="blue">Blue side</option>
                  <option value="red">Red side</option>
                </select>
              </label>
              <label className="space-y-1.5 text-xs font-bold text-[#A09B8C]">
                <span>Game number</span>
                <input
                  aria-describedby="filter-hint"
                  className={FIELD_CLASS}
                  inputMode="numeric"
                  min="1"
                  onChange={(event) => setGameNumber(event.target.value)}
                  placeholder="Any game"
                  type="number"
                  value={gameNumber}
                />
              </label>
              <label className="space-y-1.5 text-xs font-bold text-[#A09B8C]">
                <span>Score before game</span>
                <input
                  aria-describedby="filter-hint"
                  aria-invalid={Boolean(scoreBefore.trim() && !SCORE_PATTERN.test(scoreBefore.trim()))}
                  className={FIELD_CLASS}
                  inputMode="numeric"
                  onChange={(event) => setScoreBefore(event.target.value)}
                  placeholder="Any score · e.g. 1-0"
                  type="text"
                  value={scoreBefore}
                />
              </label>
            </div>
            <p className="mt-3 text-[11px] leading-5 text-[#A09B8C]" id="filter-hint">
              Filters apply to both comparison reports and to Fearless and Recent Changes. Score is each team’s own wins-losses before that game; unknown results are not guessed.
            </p>
            {filterError ? <p className="mt-2 text-xs text-[#F0A0A1]" role="alert">{filterError}</p> : null}
            {teamsLoading ? <p className="mt-3 text-xs text-[#A09B8C]" role="status">Loading GRID team choices…</p> : null}
            {teamsError ? <p className="mt-3 text-xs text-[#F0A0A1]" role="alert">{teamsError}</p> : null}
            {!teamsLoading && teamsResponse && teamsResponse.status !== "available" ? (
              <p className="mt-3 text-xs leading-5 text-[#C89B3C]" role="status">{directoryMessage(teamsResponse)}</p>
            ) : null}
            {!teamsLoading && !teamsError && teams.length === 0 ? (
              <p className="mt-3 text-xs text-[#A09B8C]">No historical team choices are available. Confirm that GRID data is configured on the backend.</p>
            ) : null}
          </ReportSettings>

          <div className="relative">
            <section aria-label="Side-by-side historical reports" className="grid gap-6 lg:grid-cols-2">
              <TeamComparisonCard error={reportsError} loading={reportsLoading} report={reports.primary} teamName={primaryName} variant="team" />
              <TeamComparisonCard error={reportsError} loading={reportsLoading} report={reports.opponent} teamName={opponentName} variant="opponent" />
            </section>
            <CoverageNotes
              reports={[
                { label: primaryName, report: reports.primary },
                { label: opponentName, report: reports.opponent },
              ]}
            />

            <GameSummaryPanel
              championCatalog={championCatalog}
              completedGames={plannerDraft?.main.completed_games ?? []}
              gridTeamIds={{
                team_a: series?.team_a_grid_id ?? (primaryTeamId || null),
                team_b: series?.team_b_grid_id ?? (opponentTeamId || null),
              }}
              loading={seriesContextLoading}
              onClose={closeSummaries}
              onRefresh={refreshPlannerDraft}
              open={summariesOpen}
              panelId={SUMMARIES_PANEL_ID}
              panelRef={summariesPanelRef}
              seriesId={series?.id ?? null}
              teamNames={{
                team_a: series?.blue_team ?? (primaryTeam?.name || primaryTeamId || "Team A"),
                team_b: series?.red_team ?? (opponentTeam?.name || opponentTeamId || "Team B"),
              }}
            />

            <div className="mt-9 space-y-9">
              <SituationBreakdown
                error={situationsEntry?.error ?? null}
                kind={situationKind}
                loading={situationsReady && !situationsEntry}
                onKindChange={setSituationKind}
                situations={situationsEntry?.data ?? null}
                teamName={focusName}
              />
              <FearlessFallbacks fallback={focusReport?.fearless_fallback ?? null} loading={reportsLoading} teamName={focusName} />
              <RecentChangesSection
                error={reportsError}
                loading={reportsLoading}
                recentChanges={focusReport?.recent_changes ?? null}
                teamName={focusName}
              />
            </div>
          </div>

          <p className="pt-8 text-center text-[10px] leading-5 text-[#5B5A56]">
            Confidence labels describe sample sizes only. Historical observations do not imply Fearless Draft rules or recommend future picks.
          </p>
        </div>
      </div>
    </main>
  );
}
